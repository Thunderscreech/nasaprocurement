<?php
/*
 * Weekly report graphic: one 1200x1500 PNG (4:5, Facebook's tallest feed ratio) summarizing a
 * Monday-Sunday week of contract actions on the tracked contracts, plus SAM.gov notices.
 *
 *   php render_weekly_report.php                      last full week -> rendered_reports/weekly-<monday>.png
 *   php render_weekly_report.php 2026-11-23           the week starting that Monday
 *   php render_weekly_report.php 2026-11-23 /tmp/x.png
 *
 * Weeks are by contract ACTION date. hv_aware_date can't be used: everything before 2026-11-11
 * was bulk-seeded that day. USAspending posts actions a few days late, so render after midweek.
 * Read-only: this script never posts anything.
 */
require_once __DIR__.'/common.inc';
require_once __DIR__.'/render_lib.inc';

const WR_W		= 1200;
const WR_H		= 1500;
const WR_TREND_WEEKS	= 12;
const WR_PROGRAMS	= 5;	//Program bars before the rest are lumped into "Other"
const WR_TOP_ACTIONS	= 5;

/* ======================================================================
   Data
   ====================================================================== */

function wr_week_start($date = null)
{
	if ($date)
	{
		$t	= strtotime($date);
		return date('Y-m-d', strtotime('monday this week', $t));
	}
	return date('Y-m-d', strtotime('monday last week'));	//Last complete Mon-Sun
}

function wr_rows($conn, $sql, $params = array())
{
	return db_query($conn, $sql, $params)->fetch_all(MYSQLI_ASSOC);
}

function weekly_report_data($conn, $start)
{
	$end		= date('Y-m-d', strtotime("$start +6 days"));
	$trend_from	= date('Y-m-d', strtotime("$start -".(WR_TREND_WEEKS - 1).' weeks'));

	//Contracts, with each one's top-level program (follow hv_parent_id to the root)
	$contracts	= array();
	foreach (wr_rows($conn, "SELECT c.hv_contract_id id, c.hv_contract_description name, c.hv_parent_id parent,
			d.recipient_name recipient, d.recipient_state r_state, d.pop_state p_state, d.pop_city p_city
		FROM hv_contracts c LEFT JOIN hv_contract_details d ON d.hv_contract_id = c.hv_contract_id") as $r)
	{
		$contracts[$r['id']]	= $r;
	}
	$root_of	= function ($id) use ($contracts)
	{
		$seen	= array();
		while (!empty($contracts[$id]['parent']) && isset($contracts[$contracts[$id]['parent']]) && !isset($seen[$id]))
		{
			$seen[$id]	= 1;
			$id		= $contracts[$id]['parent'];
		}
		return $id;
	};

	$mods	= wr_rows($conn, "SELECT hv_contract_id cid, hv_mod_action_date date, hv_mod_obligation amt, hv_mod_number no,
			hv_mod_action_type type, hv_mod_action_description tdesc, hv_mod_description descr
		FROM hv_contract_modifications WHERE hv_mod_action_date BETWEEN ? AND ? ORDER BY hv_mod_action_date", array($trend_from, $end));

	//Weekly net totals for the trend (oldest first, empty weeks included)
	$weeks	= array();
	for ($i = WR_TREND_WEEKS - 1; $i >= 0; $i--)
	{
		$weeks[date('Y-m-d', strtotime("$start -$i weeks"))]	= 0.0;
	}

	$week_mods	= array();
	foreach ($mods as $m)
	{
		$m['amt']	= (float)$m['amt'];
		$ws		= date('Y-m-d', strtotime('monday this week', strtotime($m['date'])));
		if (isset($weeks[$ws]))
		{
			$weeks[$ws]	+= $m['amt'];
		}
		if ($m['date'] >= $start && isset($contracts[$m['cid']]))
		{
			$m['c']		= $contracts[$m['cid']];
			$m['root']	= $contracts[$root_of($m['cid'])];
			$week_mods[]	= $m;
		}
	}

	$money		= array_filter($week_mods, function ($m) { return $m['amt'] != 0; });
	$programs	= array();
	$states		= array();
	$touched	= array();
	foreach ($week_mods as $m)
	{
		$touched[$m['cid']]	= 1;
	}
	foreach ($money as $m)
	{
		$p	= $m['root']['id'];
		if (!isset($programs[$p]))
		{
			$programs[$p]	= array('name' => $m['root']['name'], 'amt' => 0.0, 'n' => 0);
		}
		$programs[$p]['amt']	+= $m['amt'];
		$programs[$p]['n']++;

		//Where the work is done; fall back to the recipient's state
		$st	= strtoupper(trim($m['c']['p_state'] ?: $m['c']['r_state'] ?: ''));
		if ($st !== '')
		{
			$states[$st]	= ($states[$st] ?? 0) + $m['amt'];
		}
	}
	uasort($programs, function ($a, $b) { return abs($b['amt']) <=> abs($a['amt']); });

	$top	= array_values($money);
	usort($top, function ($a, $b) { return abs($b['amt']) <=> abs($a['amt']); });

	$notices	= wr_rows($conn, "SELECT type, COUNT(*) n, COALESCE(SUM(award_amount), 0) amt
		FROM opportunities WHERE postedDate BETWEEN ? AND ? GROUP BY type ORDER BY n DESC", array($start, $end));

	$added		= array_sum(array_map(function ($m) { return max(0, $m['amt']); }, $money));
	$removed	= array_sum(array_map(function ($m) { return min(0, $m['amt']); }, $money));

	return array(
		'start'		=> $start,
		'end'		=> $end,
		'net'		=> $added + $removed,
		'added'		=> $added,
		'removed'	=> $removed,
		'actions'	=> count($week_mods),
		'funding'	=> count($money),
		'contracts'	=> count($touched),
		'programs'	=> $programs,
		'states'	=> $states,
		'top'		=> array_slice($top, 0, WR_TOP_ACTIONS),
		'weeks'		=> $weeks,
		'notices'	=> $notices,
	);
}

/* ======================================================================
   Drawing helpers
   ====================================================================== */

define('WR_FONT',	RL_FONTS.'Product_Sans_Regular.ttf');
define('WR_BOLD',	RL_FONTS.'Product_Sans_Bold.ttf');
define('WR_LOGO',	__DIR__.'/web/logo.png');

function wr_money($v)
{
	$a	= abs($v);
	$s	= $v < 0 ? '-$' : '$';
	if ($a >= 1e9) return $s.number_format($a / 1e9, $a >= 1e11 ? 0 : 2).'B';
	if ($a >= 1e6) return $s.number_format($a / 1e6, $a >= 1e8 ? 0 : 1).'M';
	if ($a >= 1e3) return $s.number_format($a / 1e3, $a >= 1e5 ? 0 : 1).'K';
	return $s.number_format($a, 0);
}

function wr_title($s)
{
	$s	= rl_clean((string)$s, true);
	if (preg_match('/[a-z]/', $s)) return $s;
	$s	= ucwords(strtolower($s));
	$s	= preg_replace_callback('/\b(Llc|Usa|Nasa|Ii|Iii|Iv|Sls|Hls|Llp|Lp|Clps|Iss|Eus|Ula|Spacex)\b/', function ($m) { return strtoupper($m[1]); }, $s);
	//Lowercase small words, except as the first word ("The Boeing Company" keeps its capital)
	return preg_replace_callback('/(?<=\s)(Of|And|The)\b/', function ($m) { return strtolower($m[1]); }, $s);
}

function wr_color($im, $hex, $alpha = 0)
{
	$hex	= ltrim($hex, '#');
	return imagecolorallocatealpha($im, hexdec(substr($hex, 0, 2)), hexdec(substr($hex, 2, 2)), hexdec(substr($hex, 4, 2)), $alpha);
}

//Mix two hex colors; t=0 -> a, t=1 -> b
function wr_mix($a, $b, $t)
{
	$a	= ltrim($a, '#');
	$b	= ltrim($b, '#');
	$out	= '';
	for ($i = 0; $i < 6; $i += 2)
	{
		$out	.= sprintf('%02x', (int)round(hexdec(substr($a, $i, 2)) * (1 - $t) + hexdec(substr($b, $i, 2)) * $t));
	}
	return $out;
}

function wr_text($im, $text, $font, $size, $color, $x, $y, $align = 'left')
{
	if ($align !== 'left')
	{
		$w	= rl_width($text, $font, $size);
		$x	-= $align === 'right' ? $w : $w / 2;
	}
	imagettftext($im, $size, 0, (int)round($x), (int)round($y), $color, $font, $text);
}

function wr_rrect($im, $x1, $y1, $x2, $y2, $r, $color)
{
	$x1 = (int)$x1; $y1 = (int)$y1; $x2 = (int)$x2; $y2 = (int)$y2;
	$r	= (int)min($r, ($x2 - $x1) / 2, ($y2 - $y1) / 2);
	if ($r < 1)
	{
		imagefilledrectangle($im, $x1, $y1, $x2, $y2, $color);
		return;
	}
	imagefilledrectangle($im, $x1 + $r, $y1, $x2 - $r, $y2, $color);
	imagefilledrectangle($im, $x1, $y1 + $r, $x2, $y2 - $r, $color);
	foreach (array(array($x1 + $r, $y1 + $r), array($x2 - $r, $y1 + $r), array($x1 + $r, $y2 - $r), array($x2 - $r, $y2 - $r)) as $c)
	{
		imagefilledellipse($im, $c[0], $c[1], $r * 2, $r * 2, $color);
	}
}

function wr_card($im, $x1, $y1, $x2, $y2, $P)
{
	wr_rrect($im, $x1, $y1 + 2, $x2, $y2 + 2, 14, $P['shadow']);
	wr_rrect($im, $x1, $y1, $x2, $y2, 14, $P['border']);
	wr_rrect($im, $x1 + 1, $y1 + 1, $x2 - 1, $y2 - 1, 13, $P['card']);
}

function wr_heading($im, $text, $sub, $x, $y, $P)
{
	wr_text($im, $text, WR_BOLD, 19, $P['text'], $x, $y);
	if ($sub !== '')
	{
		wr_text($im, $sub, WR_FONT, 13.5, $P['muted'], $x + rl_width($text, WR_BOLD, 19) + 12, $y);
	}
}

/* ---------- US tile map: one square per state (+DC), roughly in place ---------- */
const WR_TILES = array(
	'AK' => array(0, 0), 'ME' => array(10, 0),
	'WI' => array(5, 1), 'VT' => array(9, 1), 'NH' => array(10, 1),
	'WA' => array(0, 2), 'ID' => array(1, 2), 'MT' => array(2, 2), 'ND' => array(3, 2), 'MN' => array(4, 2), 'IL' => array(5, 2),
	'MI' => array(6, 2), 'NY' => array(8, 2), 'MA' => array(9, 2),
	'OR' => array(0, 3), 'NV' => array(1, 3), 'WY' => array(2, 3), 'SD' => array(3, 3), 'IA' => array(4, 3), 'IN' => array(5, 3),
	'OH' => array(6, 3), 'PA' => array(7, 3), 'NJ' => array(8, 3), 'CT' => array(9, 3), 'RI' => array(10, 3),
	'CA' => array(0, 4), 'UT' => array(1, 4), 'CO' => array(2, 4), 'NE' => array(3, 4), 'MO' => array(4, 4), 'KY' => array(5, 4),
	'WV' => array(6, 4), 'VA' => array(7, 4), 'MD' => array(8, 4), 'DE' => array(9, 4),
	'AZ' => array(1, 5), 'NM' => array(2, 5), 'KS' => array(3, 5), 'AR' => array(4, 5), 'TN' => array(5, 5), 'NC' => array(6, 5),
	'SC' => array(7, 5), 'DC' => array(8, 5),
	'OK' => array(3, 6), 'LA' => array(4, 6), 'MS' => array(5, 6), 'AL' => array(6, 6), 'GA' => array(7, 6),
	'HI' => array(0, 7), 'TX' => array(3, 7), 'FL' => array(8, 7),
);

function wr_tile_map($im, $states, $x, $y, $w, $P)
{
	$cols	= 11;
	$gap	= 5;
	$size	= (int)floor(($w - $gap * ($cols - 1)) / $cols);
	$max	= max(1, max(array_map('abs', $states ?: array(0))));
	foreach (WR_TILES as $st => $pos)
	{
		$tx	= $x + $pos[0] * ($size + $gap);
		$ty	= $y + $pos[1] * ($size + $gap);
		$v	= $states[$st] ?? null;
		if ($v === null || $v == 0)
		{
			wr_rrect($im, $tx, $ty, $tx + $size, $ty + $size, 6, $P['tile']);
			wr_text($im, $st, WR_FONT, 11.5, $P['tile_text'], $tx + $size / 2, $ty + $size / 2 + 5, 'center');
			continue;
		}
		//Square-root scale so one huge action doesn't wash every other state out
		$t	= 0.28 + 0.72 * sqrt(abs($v) / $max);
		$hex	= $v < 0 ? wr_mix($P['tile_hex'], $P['neg_hex'], $t) : wr_mix($P['tile_hex'], $P['red_hex'], $t);
		$fg	= $t > 0.55 ? $P['white'] : $P['text'];
		wr_rrect($im, $tx, $ty, $tx + $size, $ty + $size, 6, wr_color($im, $hex));
		wr_text($im, $st, WR_BOLD, 12.5, $fg, $tx + $size / 2, $ty + $size / 2 - 1, 'center');
		$label	= wr_money($v);
		$ls	= rl_width($label, WR_FONT, 10.5) > $size - 6 ? 9 : 10.5;
		wr_text($im, $label, WR_FONT, $ls, $fg, $tx + $size / 2, $ty + $size / 2 + 15, 'center');
	}
	return $y + 8 * ($size + $gap) - $gap;
}

/* ======================================================================
   Render
   ====================================================================== */

function render_weekly_report($d, $out)
{
	$im	= imagecreatetruecolor(WR_W, WR_H);
	imageantialias($im, true);
	imagesavealpha($im, false);

	$P	= array(
		'bg'		=> wr_color($im, '#f4f4f2'),
		'card'		=> wr_color($im, '#ffffff'),
		'border'	=> wr_color($im, '#e2e1dc'),
		'shadow'	=> wr_color($im, '#ebeae6'),
		'text'		=> wr_color($im, '#1d1d1b'),
		'text2'		=> wr_color($im, '#4a4945'),
		'muted'		=> wr_color($im, '#7a7872'),
		'grid'		=> wr_color($im, '#ecebe7'),
		'red'		=> wr_color($im, '#e00000'),
		'neg'		=> wr_color($im, '#c4314b'),
		'white'		=> wr_color($im, '#ffffff'),
		'bar_old'	=> wr_color($im, '#cfcdc6'),
		'tile'		=> wr_color($im, '#efeeea'),
		'tile_text'	=> wr_color($im, '#b4b2ab'),
		'tile_hex'	=> 'f6d9d5',
		'red_hex'	=> 'c80000',
		'neg_hex'	=> '6e4bb8',
	);
	imagefilledrectangle($im, 0, 0, WR_W, WR_H, $P['bg']);

	$M	= 40;			//Outer margin
	$inner	= WR_W - 2 * $M;

	/* ---------- Header ---------- */
	imagefilledrectangle($im, 0, 0, WR_W, 8, $P['red']);
	$logo	= @imagecreatefrompng(WR_LOGO);
	if ($logo)
	{
		$lh	= 86;
		$lw	= (int)round(imagesx($logo) * $lh / imagesy($logo));
		imagecopyresampled($im, $logo, $M, 34, 0, 0, $lw, $lh, imagesx($logo), imagesy($logo));
		imagedestroy($logo);
	}
	$s	= strtotime($d['start']);
	$e	= strtotime($d['end']);
	$range	= date('M j', $s).' – '.(date('M', $s) === date('M', $e) ? date('j', $e) : date('M j', $e)).', '.date('Y', $e);
	wr_text($im, 'WEEKLY CONTRACT REPORT', WR_BOLD, 15, $P['red'], WR_W - $M, 62, 'right');
	wr_text($im, $range, WR_BOLD, 34, $P['text'], WR_W - $M, 106, 'right');

	/* ---------- KPI row ---------- */
	$y	= 150;
	$kh	= 118;
	$kw	= ($inner - 3 * 16) / 4;
	$notice_n	= array_sum(array_column($d['notices'], 'n'));
	$kpis	= array(
		array('NET OBLIGATED', wr_money($d['net']), $d['net'] < 0 ? $P['neg'] : $P['text'],
			'+'.wr_money($d['added']).' added'.($d['removed'] < 0 ? ' · '.wr_money($d['removed']).' removed' : '')),
		array('FUNDING ACTIONS', number_format($d['funding']), $P['text'],
			number_format($d['actions'] - $d['funding']).' more with no money'),
		array('CONTRACTS CHANGED', number_format($d['contracts']), $P['text'],
			'across '.count($d['programs']).' program'.(count($d['programs']) === 1 ? '' : 's')),
		array('SAM.GOV NOTICES', number_format($notice_n), $P['text'], wr_notice_note($d['notices'])),
	);
	foreach ($kpis as $i => $k)
	{
		$x	= $M + $i * ($kw + 16);
		wr_card($im, $x, $y, $x + $kw, $y + $kh, $P);
		wr_text($im, $k[0], WR_BOLD, 12, $P['muted'], $x + 20, $y + 34);
		wr_text($im, $k[1], WR_BOLD, 34, $k[2], $x + 20, $y + 78);
		wr_text($im, rl_ellipsize($k[3], WR_FONT, 12.5, $kw - 36), WR_FONT, 12.5, $P['muted'], $x + 20, $y + 102);
	}

	/* ---------- Map + programs ---------- */
	$y	+= $kh + 18;
	$mh	= 480;
	$mw	= 560;
	wr_card($im, $M, $y, $M + $mw, $y + $mh, $P);
	wr_heading($im, 'Where the work is done', 'net $ by state', $M + 22, $y + 40, $P);
	$map_bottom	= wr_tile_map($im, $d['states'], $M + 22, $y + 64, $mw - 44, $P);
	if (!$d['states'])
	{
		wr_text($im, 'No funding actions this week', WR_FONT, 15, $P['muted'], $M + $mw / 2, $y + $mh / 2, 'center');
	}
	wr_text($im, 'Place of performance, or the company’s state when none is listed.', WR_FONT, 12, $P['muted'], $M + 22, $map_bottom + 28);

	$px	= $M + $mw + 18;
	$pw	= WR_W - $M - $px;
	wr_card($im, $px, $y, $px + $pw, $y + $mh, $P);
	wr_heading($im, 'Programs funded', 'net $ this week', $px + 22, $y + 40, $P);
	$bars_end	= wr_program_bars($im, $d['programs'], $px + 22, $y + 72, $pw - 44, $y + $mh - ($d['notices'] ? 128 : 24), $P);
	if ($d['notices'] && $y + $mh - $bars_end >= 120)
	{
		wr_notice_list($im, $d['notices'], $px + 22, $y + $mh - 112, $pw - 44, $P);
	}

	/* ---------- Trend ---------- */
	$y	+= $mh + 18;
	$th	= 300;
	wr_card($im, $M, $y, WR_W - $M, $y + $th, $P);
	$avg	= array_sum(array_slice($d['weeks'], 0, -1)) / max(1, count($d['weeks']) - 1);
	wr_heading($im, 'Spending trend', WR_TREND_WEEKS.' weeks of net obligations · prior-week average '.wr_money($avg), $M + 22, $y + 40, $P);
	wr_trend($im, $d['weeks'], $avg, $M + 22, $y + 62, $inner - 44, $th - 62 - 46, $P);

	/* ---------- Biggest actions ---------- */
	$y	+= $th + 18;
	$bh	= WR_H - 58 - $y;
	wr_card($im, $M, $y, WR_W - $M, $y + $bh, $P);
	wr_heading($im, 'Biggest actions', '', $M + 22, $y + 40, $P);
	wr_top_actions($im, $d['top'], $M + 22, $y + 62, $inner - 44, $y + $bh - 10, $P);

	/* ---------- Footer ---------- */
	wr_text($im, 'Data: USAspending.gov (tracked contracts, by action date) and SAM.gov. Recent weeks fill in as agencies report.', WR_FONT, 12.5, $P['muted'], $M, WR_H - 24);
	wr_text($im, 'deltayeet.net/nasaprocurement', WR_BOLD, 14, $P['red'], WR_W - $M, WR_H - 24, 'right');

	$ok	= imagepng($im, $out, 9);
	imagedestroy($im);
	return $ok;
}

function wr_notice_note($notices)
{
	$by	= array_column($notices, 'n', 'type');
	$sol	= ($by['Solicitation'] ?? 0) + ($by['Combined Synopsis/Solicitation'] ?? 0);
	$parts	= array();
	if ($sol) $parts[] = "$sol solicitation".($sol === 1 ? '' : 's');
	if (!empty($by['Award Notice'])) $parts[] = $by['Award Notice'].' award'.($by['Award Notice'] == 1 ? '' : 's');
	return $parts ? implode(' · ', $parts) : 'posted this week';
}

//SAM.gov notice counts by type, as a compact block at the foot of the programs card
function wr_notice_list($im, $notices, $x, $y, $w, $P)
{
	imageline($im, $x, $y, $x + $w, $y, $P['grid']);
	wr_text($im, 'SAM.GOV NOTICES POSTED', WR_BOLD, 12, $P['muted'], $x, $y + 28);
	$short	= array('Combined Synopsis/Solicitation' => 'Combined synopsis', 'Special Notice' => 'Special notices',
		'Sources Sought' => 'Sources sought', 'Solicitation' => 'Solicitations', 'Presolicitation' => 'Presolicitations',
		'Award Notice' => 'Award notices', 'Justification' => 'Justifications', 'Sale of Surplus Property' => 'Surplus sales',
		'Intent to Bundle Requirements (DoD-Funded)' => 'Intent to bundle');
	$colw	= $w / 3;
	foreach (array_slice($notices, 0, 6) as $i => $n)
	{
		$cx	= $x + ($i % 3) * $colw;
		$cy	= $y + 58 + intdiv($i, 3) * 30;
		wr_text($im, number_format($n['n']), WR_BOLD, 17, $P['text'], $cx, $cy);
		$label	= $short[$n['type']] ?? $n['type'];
		if ($n['type'] === 'Award Notice' && $n['amt'] > 0) $label .= ' ('.wr_money($n['amt']).')';
		wr_text($im, rl_ellipsize($label, WR_FONT, 12.5, $colw - 44), WR_FONT, 12.5, $P['text2'], $cx + 34, $cy - 1);
	}
}

//Returns the y just below the last bar
function wr_program_bars($im, $programs, $x, $y, $w, $bottom, $P)
{
	if (!$programs)
	{
		wr_text($im, 'No funding actions this week', WR_FONT, 15, $P['muted'], $x + $w / 2, $y + 60, 'center');
		return $y + 90;
	}
	$list	= array_values(array_slice($programs, 0, WR_PROGRAMS));
	$rest	= array_slice($programs, WR_PROGRAMS);
	if ($rest)
	{
		$list[]	= array('name' => count($rest).' other programs', 'amt' => array_sum(array_column($rest, 'amt')), 'n' => array_sum(array_column($rest, 'n')), 'other' => 1);
	}
	$max	= max(array_map(function ($p) { return abs($p['amt']); }, $list));
	$row	= min(56, ($bottom - $y) / count($list));
	$valw	= 92;
	foreach ($list as $i => $p)
	{
		$ry	= $y + $i * $row;
		$name	= rl_ellipsize(wr_title($p['name']), WR_BOLD, 14, $w - $valw - 8);
		wr_text($im, $name, WR_BOLD, 14, $P['text'], $x, $ry + 16);
		wr_text($im, $p['n'].' action'.($p['n'] == 1 ? '' : 's'), WR_FONT, 12, $P['muted'], $x + $w, $ry + 16, 'right');
		$bw	= max(3, ($w - $valw) * abs($p['amt']) / $max);
		$color	= $p['amt'] < 0 ? $P['neg'] : (!empty($p['other']) ? $P['bar_old'] : $P['red']);
		wr_rrect($im, $x, $ry + 25, $x + $bw, $ry + 41, 4, $color);
		wr_text($im, wr_money($p['amt']), WR_BOLD, 14, $p['amt'] < 0 ? $P['neg'] : $P['text'], $x + $bw + 9, $ry + 39);
	}
	return $y + count($list) * $row;
}

function wr_trend($im, $weeks, $avg, $x, $y, $w, $h, $P)
{
	$vals	= array_values($weeks);
	$keys	= array_keys($weeks);
	$hi	= max(1, max($vals), $avg);
	$lo	= min(0, min($vals));
	$scale	= function ($v) use ($y, $h, $hi, $lo) { return $y + $h - ($v - $lo) / ($hi - $lo) * $h; };
	$labw	= 64;
	$cx	= $x + $labw;
	$cw	= $w - $labw;

	//Grid: 0 and a couple of round steps
	$step	= wr_nice_step(($hi - $lo) / 3);
	for ($g = ceil($lo / $step) * $step; $g <= $hi + 1; $g += $step)
	{
		$gy	= (int)round($scale($g));
		imageline($im, $cx, $gy, $x + $w, $gy, $g == 0 ? $P['border'] : $P['grid']);
		wr_text($im, wr_money($g), WR_FONT, 11.5, $P['muted'], $cx - 10, $gy + 4, 'right');
	}

	$n	= count($vals);
	$slot	= $cw / $n;
	$bw	= $slot * 0.62;
	$zero	= $scale(0);
	foreach ($vals as $i => $v)
	{
		$bx	= $cx + $i * $slot + ($slot - $bw) / 2;
		$last	= $i === $n - 1;
		$color	= $v < 0 ? $P['neg'] : ($last ? $P['red'] : $P['bar_old']);
		if ($v != 0)
		{
			$top	= min($zero, $scale($v));
			$bot	= max($zero, $scale($v));
			wr_rrect($im, $bx, $top, $bx + $bw, max($top + 2, $bot), 3, $color);
		}
		if ($last || $i % 2 === ($n - 1) % 2)
		{
			wr_text($im, date('M j', strtotime($keys[$i])), $last ? WR_BOLD : WR_FONT, 11.5, $last ? $P['text'] : $P['muted'], $bx + $bw / 2, $y + $h + 22, 'center');
		}
		if ($last)
		{
			wr_text($im, wr_money($v), WR_BOLD, 13, $P['text'], $bx + $bw / 2, min($zero, $scale($v)) - 8, 'center');
		}
	}
	//Average of the prior weeks, dashed
	$ay	= (int)round($scale($avg));
	imagesetstyle($im, array_merge(array_fill(0, 7, $P['text2']), array_fill(0, 5, IMG_COLOR_TRANSPARENT)));
	imagesetthickness($im, 2);
	imageline($im, $cx, $ay, $x + $w - 34, $ay, IMG_COLOR_STYLED);
	imagesetthickness($im, 1);
	wr_text($im, 'avg', WR_BOLD, 11.5, $P['text2'], $x + $w, $ay + 4, 'right');
}

function wr_nice_step($raw)
{
	if ($raw <= 0) return 1;
	$p	= pow(10, floor(log10($raw)));
	foreach (array(1, 2, 2.5, 5, 10) as $m)
	{
		if ($m * $p >= $raw) return $m * $p;
	}
	return 10 * $p;
}

function wr_top_actions($im, $top, $x, $y, $w, $bottom, $P)
{
	if (!$top)
	{
		wr_text($im, 'No funding actions this week', WR_FONT, 15, $P['muted'], $x + $w / 2, ($y + $bottom) / 2, 'center');
		return;
	}
	$row	= min(50, ($bottom - $y) / count($top));
	$amtw	= 130;
	foreach ($top as $i => $m)
	{
		$ry	= $y + $i * $row;
		if ($i)
		{
			imageline($im, $x, (int)$ry, $x + $w, (int)$ry, $P['grid']);
		}
		wr_text($im, wr_money($m['amt']), WR_BOLD, 19, $m['amt'] < 0 ? $P['neg'] : $P['red'], $x, $ry + 32);
		$name	= wr_title($m['c']['name']);
		$who	= wr_title($m['c']['recipient'] ?: '').' · '.date('M j', strtotime($m['date'])).' · '.wr_title($m['tdesc']);
		wr_text($im, rl_ellipsize($name, WR_BOLD, 14.5, $w - $amtw), WR_BOLD, 14.5, $P['text'], $x + $amtw, $ry + 22);
		wr_text($im, rl_ellipsize($who, WR_FONT, 12.5, $w - $amtw), WR_FONT, 12.5, $P['muted'], $x + $amtw, $ry + 41);
	}
}

/* ======================================================================
   CLI
   ====================================================================== */

if (PHP_SAPI === 'cli' && realpath($argv[0]) === __FILE__)
{
	$start	= wr_week_start($argv[1] ?? null);
	$out	= $argv[2] ?? __DIR__."/rendered_reports/weekly-$start.png";
	@mkdir(dirname($out), 0755, true);
	$d	= weekly_report_data($conn, $start);
	if (!render_weekly_report($d, $out))
	{
		fwrite(STDERR, "Render failed\n");
		exit(1);
	}
	printf("Week %s..%s: %d actions, %d funding, net %s -> %s\n", $d['start'], $d['end'], $d['actions'], $d['funding'], wr_money($d['net']), $out);
}

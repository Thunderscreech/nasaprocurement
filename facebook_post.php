<?php
/*
 * Posts to the NASA Procurement Facebook Page.
 *
 *   php facebook_post.php changes [--dry-run]            significant new contract actions (hourly cron, after contract_monitor)
 *   php facebook_post.php weekly [YYYY-MM-DD] [--dry-run] [--force]
 *                                                        weekly report graphic for the week containing that date
 *                                                        (default: last full Mon-Sun week); --force reposts a week
 *
 * --dry-run prints what would be posted and changes nothing. Obeys the bot's on/off switch
 * (turnoff.php / turnon.php). Every post is recorded in fb_posts, so nothing is posted twice.
 *
 * The first real "changes" run records every currently eligible action as 'baseline' without
 * posting, so turning this on doesn't flood the Page with the last few days' actions.
 *
 * Thresholds can be overridden in config.ini:
 *   FB_MIN_AMOUNT     post any action moving at least this much, either way (default 10000000)
 *   FB_MIN_NEW_AWARD  post a base award (new contract or task order) at least this big (default 1000000)
 *   FB_MAX_AGE_DAYS   ignore actions dated longer ago than this (default 45)
 *   FB_WINDOW_HOURS   only actions the bot first saw this recently (default 72)
 *   FB_MAX_PER_RUN    posts per run; the rest wait for the next run (default 3)
 */
require_once __DIR__.'/common.inc';
require_once __DIR__.'/facebook_lib.inc';
require_once __DIR__.'/render_weekly_report.php';

const FB_SITE		= 'https://deltayeet.net/nasaprocurement/';
const FB_MAX_ATTEMPTS	= 3;

$args	= array_slice($argv, 1);
$dry	= in_array('--dry-run', $args);
$force	= in_array('--force', $args);
$pos	= array_values(array_filter($args, function ($a) { return substr($a, 0, 2) !== '--'; }));
$mode	= $pos[0] ?? '';

if (!in_array($mode, array('changes', 'weekly')))
{
	fwrite(STDERR, "Usage: php facebook_post.php changes|weekly [YYYY-MM-DD] [--dry-run] [--force]\n");
	exit(2);
}

$active	= db_query($conn, "SELECT control_data FROM control_data WHERE control_name = 'active'")->fetch_row()[0] ?? '0';
if ($active !== '1' && !$dry)
{
	echo "The bot is switched off (turnon.php to resume). Exiting.\n";
	exit(0);
}
echo $dry ? "DRY RUN: nothing will be posted or recorded.\n" : '';

try
{
	if ($mode === 'changes')
	{
		fb_post_changes($conn, $dry);
	} else
	{
		fb_post_weekly($conn, $pos[1] ?? null, $dry, $force);
	}
	sc_errors_recovered();
} catch (Throwable $e)
{
	fb_report_error($e);
	exit(1);
}

/* ======================================================================
   Significant contract actions
   ====================================================================== */

function fb_post_changes($conn, $dry)
{
	$min		= (float)cfg('FB_MIN_AMOUNT', 10000000);
	$min_new	= (float)cfg('FB_MIN_NEW_AWARD', 1000000);
	$age		= (int)cfg('FB_MAX_AGE_DAYS', 45);
	$window		= (int)cfg('FB_WINDOW_HOURS', 72);
	$per_run	= (int)cfg('FB_MAX_PER_RUN', 3);

	//Eligible: big enough, recent, first seen recently, on a contract past its silent first sync,
	//and not yet posted (or failed fewer than FB_MAX_ATTEMPTS times)
	$rows	= db_query($conn, "SELECT m.hv_mod_id mod_id, m.hv_contract_id cid, m.hv_mod_obligation amt, m.hv_mod_number no,
			m.hv_mod_action_description tdesc, m.hv_mod_action_date date, m.hv_mod_description descr, m.hv_aware_date aware,
			c.hv_contract_description name, c.hv_parent_id parent, p.hv_contract_description parent_name,
			d.recipient_name recipient, f.status, f.attempts
		FROM hv_contract_modifications m
		JOIN hv_contracts c ON c.hv_contract_id = m.hv_contract_id AND c.hv_seeded = 1
		LEFT JOIN hv_contracts p ON p.hv_contract_id = c.hv_parent_id
		LEFT JOIN hv_contract_details d ON d.hv_contract_id = m.hv_contract_id
		LEFT JOIN fb_posts f ON f.post_key = CONCAT('mod:', m.hv_mod_id)
		WHERE m.hv_aware_date >= NOW() - INTERVAL ? HOUR
		  AND m.hv_mod_action_date >= CURDATE() - INTERVAL ? DAY
		  AND (ABS(m.hv_mod_obligation) >= ? OR (m.hv_mod_number IN ('', '0') AND m.hv_mod_obligation >= ?))
		  AND (f.post_key IS NULL OR (f.status = 'failed' AND f.attempts < ?))
		ORDER BY m.hv_mod_action_date, m.hv_aware_date, m.hv_mod_id",
		array($window, $age, $min, $min_new, FB_MAX_ATTEMPTS))->fetch_all(MYSQLI_ASSOC);

	echo count($rows)." eligible action(s).\n";

	//First real run: remember what's already there instead of posting it
	$any	= db_query($conn, "SELECT COUNT(*) FROM fb_posts WHERE kind = 'mod'")->fetch_row()[0];
	if (!$any && !$dry)
	{
		foreach ($rows as $r)
		{
			fb_record($conn, 'mod:'.$r['mod_id'], 'mod', 'baseline', null, fb_change_message($r), null, 0);
		}
		echo "First run: recorded ".count($rows)." existing action(s) as baseline without posting.\n";
		if (!$rows)
		{
			//Leave a marker so the next run knows the baseline is done
			fb_record($conn, 'mod:baseline-'.date('Ymd-His'), 'mod', 'baseline', null, 'Baseline marker: nothing eligible at first run', null, 0);
		}
		return;
	}

	$posted	= 0;
	foreach ($rows as $r)
	{
		if ($posted >= $per_run)
		{
			echo "Per-run cap of $per_run reached; the rest wait for the next run.\n";
			break;
		}
		$msg	= fb_change_message($r);
		$link	= fb_contract_link($r['cid']);
		echo "\n---- ".$r['mod_id']." ----\n$msg\n[link preview: $link]\n";
		if ($dry)
		{
			continue;
		}
		try
		{
			$id	= fb_post_text($msg, $link);
			fb_record($conn, 'mod:'.$r['mod_id'], 'mod', 'posted', $id, $msg, null, (int)$r['attempts'] + 1);
			echo "Posted: $id\n";
			$posted++;
		} catch (Throwable $e)
		{
			fb_record($conn, 'mod:'.$r['mod_id'], 'mod', 'failed', null, $msg, $e->getMessage(), (int)$r['attempts'] + 1);
			fb_report_error($e);
			if (fb_is_auth_error($e))
			{
				return;	//Every other post would fail the same way
			}
		}
	}
}

function fb_change_message($r)
{
	$amt	= (float)$r['amt'];
	$name	= fb_short_name($r['name'], $r['parent_name']);
	$base	= in_array((string)$r['no'], array('', '0'), true);
	$who	= wr_title($r['recipient'] ?? '');

	if ($amt < 0)
	{
		$head	= 'NASA removed '.wr_money(-$amt).' from '.$name;
	} elseif ($base)
	{
		$head	= 'New NASA award: '.wr_money($amt).($who !== '' ? ' to '.$who : '').' for '.$name;
	} else
	{
		$head	= 'NASA added '.wr_money($amt).' to '.$name;
	}

	$lines		= array($head);
	$meta		= array_filter(array($base ? '' : $who, wr_title($r['tdesc']), date('M j, Y', strtotime($r['date']))));
	$lines[]	= implode(' · ', $meta);
	$desc	= fb_sentence_case(rl_clean((string)$r['descr'], true));
	if ($desc !== '' && !preg_match('/^(funding|incremental funding|fund(s|ing) only|no cost)\.?$/i', $desc))
	{
		$lines[]	= '';
		$lines[]	= '“'.(mb_strlen($desc) > 300 ? rtrim(mb_substr($desc, 0, 299)).'…' : $desc).'”';
	}
	$lines[]	= '';
	$lines[]	= 'Contract history: '.fb_contract_link($r['cid']);
	$lines[]	= 'Source: https://www.usaspending.gov/award/'.rawurlencode($r['cid']);
	return implode("\n", $lines);
}

//Task orders are named "<parent name> - <PIID>: <description>": call them "<parent name> task order <PIID>"
function fb_short_name($name, $parent_name)
{
	$name	= trim((string)$name);
	if ($parent_name && strpos($name, $parent_name.' - ') === 0)
	{
		$rest	= substr($name, strlen($parent_name) + 3);
		if (preg_match('/^([A-Z0-9]{8,20})\b/', $rest, $m))
		{
			return "$parent_name task order {$m[1]}";
		}
		return $rest;
	}
	return $name;
}

//USAspending descriptions are often ALL CAPS: make them readable, leave mixed-case text alone
function fb_sentence_case($s)
{
	if ($s === '' || preg_match('/[a-z]/', $s))
	{
		return $s;
	}
	$s	= strtolower($s);
	$s	= preg_replace_callback('/(^|[.!?]\s+)([a-z])/', function ($m) { return $m[1].strtoupper($m[2]); }, $s);
	$s	= preg_replace_callback('/\(([a-z]{2,6})\)/', function ($m) { return '('.strtoupper($m[1]).')'; }, $s);	//(ccp) -> (CCP)
	return preg_replace_callback('/\b(nasa|sls|eus|iss|clps|hls|ula|ltv|ltvs|crs|usa|rs-25|rl10|icps|xevas|fy\d*)\b/i', function ($m) { return strtoupper($m[1]); }, $s);
}

function fb_contract_link($cid)
{
	return FB_SITE.'#open=c:'.rawurlencode($cid);
}

/* ======================================================================
   Weekly report
   ====================================================================== */

function fb_post_weekly($conn, $date, $dry, $force)
{
	$start	= wr_week_start($date);
	$key	= "weekly:$start";
	$prev	= db_query($conn, "SELECT status, attempts FROM fb_posts WHERE post_key = ?", array($key))->fetch_assoc();
	if ($prev && $prev['status'] === 'posted' && !$force)
	{
		echo "Week of $start was already posted (use --force to post it again).\n";
		return;
	}
	if ($prev && $prev['status'] === 'failed' && $prev['attempts'] >= FB_MAX_ATTEMPTS && !$force)
	{
		echo "Week of $start failed ".FB_MAX_ATTEMPTS." times; fix the cause and rerun with --force.\n";
		return;
	}

	$d	= weekly_report_data($conn, $start);
	$out	= __DIR__."/rendered_reports/weekly-$start.png";
	@mkdir(dirname($out), 0755, true);
	if (!render_weekly_report($d, $out))
	{
		throw new RuntimeException("Couldn't render $out");
	}
	$caption	= fb_weekly_caption($d);
	echo "Rendered $out\n\n$caption\n";
	if ($dry)
	{
		return;
	}
	try
	{
		$id	= fb_post_photo($out, $caption);
		fb_record($conn, $key, 'weekly', 'posted', $id, $caption, null, (int)($prev['attempts'] ?? 0) + 1);
		echo "\nPosted: $id\n";
	} catch (Throwable $e)
	{
		fb_record($conn, $key, 'weekly', 'failed', null, $caption, $e->getMessage(), (int)($prev['attempts'] ?? 0) + 1);
		throw $e;
	}
}

function fb_weekly_caption($d)
{
	$s	= strtotime($d['start']);
	$e	= strtotime($d['end']);
	$range	= date('M j', $s).'–'.(date('M', $s) === date('M', $e) ? date('j', $e) : date('M j', $e)).', '.date('Y', $e);
	$lines	= array("NASA contract spending, week of $range");
	$lines[]	= '';
	if ($d['funding'])
	{
		$lines[]	= 'Net obligated: '.wr_money($d['net']).' across '.$d['funding'].' funding action'.($d['funding'] == 1 ? '' : 's')
			.' on '.$d['contracts'].' contract'.($d['contracts'] == 1 ? '' : 's').($d['removed'] < 0 ? ' ('.wr_money($d['removed']).' removed)' : '').'.';
		$big	= array();
		foreach (array_slice($d['top'], 0, 3) as $m)
		{
			$big[]	= '• '.wr_money($m['amt']).': '.fb_short_name($m['c']['name'], $m['root']['id'] !== $m['c']['id'] ? $m['root']['name'] : null);
		}
		$lines[]	= '';
		$lines[]	= 'Biggest actions:';
		$lines		= array_merge($lines, $big);
	} else
	{
		$lines[]	= 'No funding actions on the tracked contracts have been reported for this week yet.';
	}
	$n	= array_sum(array_column($d['notices'], 'n'));
	if ($n)
	{
		$lines[]	= '';
		$lines[]	= "$n new NASA notices on SAM.gov, including ".wr_notice_note($d['notices']).'.';
	}
	$lines[]	= '';
	$lines[]	= 'Explore every tracked contract: '.FB_SITE;
	$lines[]	= 'Data: USAspending.gov and SAM.gov. Agencies report a few days late, so recent weeks can still grow.';
	return implode("\n", $lines);
}

/* ======================================================================
   Bookkeeping
   ====================================================================== */

function fb_record($conn, $key, $kind, $status, $fb_id, $message, $error, $attempts)
{
	db_query($conn, "INSERT INTO fb_posts (post_key, kind, status, fb_id, message, error, attempts) VALUES (?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE status = VALUES(status), fb_id = VALUES(fb_id), message = VALUES(message),
			error = VALUES(error), attempts = VALUES(attempts)",
		array($key, $kind, $status, $fb_id, $message, $error !== null ? mb_substr($error, 0, 512) : null, $attempts));
}

//Expired/revoked token or missing permission: nothing will work until a person fixes it
function fb_is_auth_error($e)
{
	return (bool)preg_match('/\(code (190|102|10|200|294)\b/', $e->getMessage());
}

function fb_report_error($e)
{
	$msg	= 'Facebook post failed: '.$e->getMessage();
	echo "$msg\n";
	if (fb_is_auth_error($e))
	{
		sc_alert_critical($msg, array('key' => 'facebook-auth', 'detail' => 'Check the Page token in facebook_config.ini'));
	} else
	{
		sc_log_error($msg);
	}
}

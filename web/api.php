<?php
/*
 * Read-only JSON API for the NASA procurement report (index.html).
 * Uses the SELECT-only login in /etc/nasaprocurement-web.ini, never the bot's own credentials.
 *
 *   api.php?action=contracts            every tracked contract + every modification (compact)
 *   api.php?action=opp_meta             filter choices for SAM.gov notices
 *   api.php?action=opps&...             searched/sorted/paged notices, plus chart + map aggregates
 *   api.php?action=opp&id=<noticeId>    one notice with its full description
 */
ob_start('ob_gzhandler');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

function fail($code, $msg)
{
	http_response_code($code);
	echo json_encode(array('error' => $msg));
	exit;
}

$cfg	= @parse_ini_file('/etc/nasaprocurement-web.ini', false, INI_SCANNER_RAW);
if (!$cfg)
{
	fail(500, 'Report is not configured');
}
try
{
	$db	= new mysqli($cfg['DB_HOST'], $cfg['DB_USER'], $cfg['DB_PASS'], $cfg['DB_NAME']);
	$db->set_charset('utf8mb4');
} catch (Throwable $e)
{
	fail(503, 'Database unavailable');
}

function q($db, $sql, $params = array())
{
	$stmt	= $db->prepare($sql);
	$stmt->execute($params ? array_values($params) : null);
	$res	= $stmt->get_result();
	$rows	= $res ? $res->fetch_all(MYSQLI_ASSOC) : array();
	$stmt->close();
	return $rows;
}

function out($data, $max_age)
{
	header("Cache-Control: public, max-age=$max_age");
	echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
	exit;
}

function num($v)
{
	return $v === null ? null : (float)$v;
}

/* ---------------- Tracked contracts (hv_*) ---------------- */

function contracts($db)
{
	$rows	= q($db, "SELECT c.hv_contract_id id, c.hv_contract_description name, c.hv_parent_id parent, c.hv_watch_children idv,
			c.hv_active active, c.hv_aware_date aware,
			d.piid, d.parent_piid, d.category, d.type_description, d.description, d.recipient_name recipient,
			d.parent_recipient_name parent_recipient, d.recipient_uei uei,
			d.recipient_city r_city, d.recipient_state r_state, d.recipient_zip5 r_zip, rz.lat r_lat, rz.lon r_lon,
			d.pop_city p_city, d.pop_state p_state, d.pop_zip5 p_zip, pz.lat p_lat, pz.lon p_lon, d.pop_country p_country,
			d.awarding_office office, d.total_obligation, d.total_outlay, d.base_and_all_options ceiling,
			d.date_signed, d.pop_start_date start, d.pop_end_date end, d.pop_potential_end_date potential_end,
			d.psc_description psc, d.naics_description naics
		FROM hv_contracts c
		LEFT JOIN hv_contract_details d ON d.hv_contract_id = c.hv_contract_id
		LEFT JOIN geo_zips rz ON rz.zip5 = d.recipient_zip5
		LEFT JOIN geo_zips pz ON pz.zip5 = d.pop_zip5
		ORDER BY c.hv_contract_description");

	$index	= array();
	foreach ($rows as $i => &$r)
	{
		$index[$r['id']]	= $i;
		foreach (array('idv', 'active') as $k)
		{
			$r[$k]	= (int)$r[$k];
		}
		foreach (array('r_lat', 'r_lon', 'p_lat', 'p_lon', 'total_obligation', 'total_outlay', 'ceiling') as $k)
		{
			$r[$k]	= num($r[$k]);
		}
	}
	unset($r);

	//Modifications as compact arrays: [contract index, action date, obligation, mod number, action type, action description idx, description idx]
	$strings	= array();
	$string_idx	= array();
	$intern		= function ($s) use (&$strings, &$string_idx)
	{
		$s	= (string)$s;
		if (!isset($string_idx[$s]))
		{
			$string_idx[$s]	= count($strings);
			$strings[]	= $s;
		}
		return $string_idx[$s];
	};

	$mods	= array();
	foreach (q($db, "SELECT hv_contract_id, hv_mod_action_date, hv_mod_obligation, hv_mod_number, hv_mod_action_type,
			hv_mod_action_description, hv_mod_description, hv_aware_date
		FROM hv_contract_modifications ORDER BY hv_mod_action_date, hv_mod_id") as $m)
	{
		if (!isset($index[$m['hv_contract_id']]))
		{
			continue;
		}
		$mods[]	= array($index[$m['hv_contract_id']], $m['hv_mod_action_date'], (float)$m['hv_mod_obligation'], $m['hv_mod_number'],
			$m['hv_mod_action_type'], $intern($m['hv_mod_action_description']), $intern($m['hv_mod_description']), substr($m['hv_aware_date'], 0, 10));
	}

	$last	= q($db, "SELECT MAX(hv_aware_date) t FROM hv_contract_modifications");
	return array('contracts' => $rows, 'mods' => $mods, 'strings' => $strings, 'updated' => $last[0]['t'] ?? null);
}

/* ---------------- SAM.gov notices (opportunities) ---------------- */

//Location: place of performance city -> contracting office ZIP -> place of performance state
const OPP_FROM	= "FROM opportunities o
	LEFT JOIN geo_states gsn ON gsn.name = o.placeOfPerformanceState
	LEFT JOIN geo_states gsc ON gsc.state = o.placeOfPerformanceState
	LEFT JOIN geo_places gp ON gp.state = COALESCE(gsn.state, gsc.state) AND gp.name = o.placeOfPerformanceCity AND o.placeOfPerformanceCity <> ''
	LEFT JOIN geo_zips gz ON gz.zip5 = LEFT(o.officeAddressZipcode, 5)
	LEFT JOIN site_names sn ON sn.officeAddressZipcode = CAST(LEFT(o.officeAddressZipcode, 5) AS UNSIGNED) AND o.officeAddressZipcode <> ''";

//Office: SAM.gov's office name is often blank or SHOUTED, so prefer the NASA site name looked up from the office ZIP
const OPP_OFFICE	= "CASE WHEN o.office LIKE '%SHARED SERVICES%' THEN 'NASA Shared Services Center'
	WHEN o.office LIKE '%IT PROCUREMENT%' THEN 'NASA IT Procurement Office'
	ELSE COALESCE(sn.site_name, NULLIF(o.office, ''), NULLIF(o.city, ''), 'Unknown') END";
const OPP_STATE		= "COALESCE(gsn.state, gsc.state, '')";

function opp_loc_sql($basis)
{
	if ($basis === 'office')
	{
		return array("gz.lat", "gz.lon");
	}
	return array("COALESCE(gp.lat, gz.lat, gsn.lat, gsc.lat)", "COALESCE(gp.lon, gz.lon, gsn.lon, gsc.lon)");
}

function opp_meta($db)
{
	return array(
		'types'		=> array_column(q($db, "SELECT type v, COUNT(*) n FROM opportunities WHERE type <> '' GROUP BY type ORDER BY n DESC"), 'n', 'v'),
		'setasides'	=> array_column(q($db, "SELECT typeOfSetAside v, COUNT(*) n FROM opportunities WHERE typeOfSetAside <> '' GROUP BY v ORDER BY n DESC"), 'n', 'v'),
		'offices'	=> array_column(q($db, "SELECT ".OPP_OFFICE." v, COUNT(*) n ".OPP_FROM." GROUP BY v ORDER BY n DESC"), 'n', 'v'),
		'states'	=> array_column(q($db, "SELECT ".OPP_STATE." v, COUNT(*) n ".OPP_FROM." GROUP BY v HAVING v <> '' ORDER BY v"), 'n', 'v'),
		'range'		=> q($db, "SELECT MIN(postedDate) min, MAX(postedDate) max, COUNT(*) n FROM opportunities")[0],
	);
}

function opps($db)
{
	$where	= array('1=1');
	$params	= array();
	$basis	= ($_GET['basis'] ?? '') === 'office' ? 'office' : 'pop';
	list($lat, $lon)	= opp_loc_sql($basis);

	$qtext	= trim((string)($_GET['q'] ?? ''));
	if ($qtext !== '')
	{
		//Every word must appear somewhere; "-word" excludes
		//(Separate LIKEs per column: much faster than LIKE on one big CONCAT once description_text is included)
		$fields	= array('o.title', 'o.solicitationNumber', 'o.noticeId', 'o.award_awardee', 'o.office', 'o.city',
			'o.placeOfPerformanceCity', 'o.placeOfPerformanceState', 'o.primaryPOCfullName');
		if (!empty($_GET['fulltext']))
		{
			$fields[]	= 'o.description_text';
		}
		foreach (array_slice(preg_split('/\s+/', $qtext), 0, 12) as $word)
		{
			$neg	= ($word[0] === '-' && strlen($word) > 1);
			$word	= $neg ? substr($word, 1) : $word;
			$like	= array();
			foreach ($fields as $f)
			{
				$like[]		= $neg ? "($f IS NULL OR $f NOT LIKE ?)" : "$f LIKE ?";
				$params[]	= '%'.addcslashes($word, '%_\\').'%';
			}
			$where[]	= "(".implode($neg ? ' AND ' : ' OR ', $like).")";
		}
	}
	foreach (array('type' => 'o.type', 'setaside' => 'o.typeOfSetAside', 'office' => OPP_OFFICE, 'state' => OPP_STATE) as $key => $col)
	{
		$vals	= array_filter(array_map('strval', (array)($_GET[$key] ?? array())), 'strlen');
		if ($vals)
		{
			$where[]	= "$col IN (".implode(',', array_fill(0, count($vals), '?')).")";
			array_push($params, ...array_values($vals));
		}
	}
	if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from'] ?? ''))
	{
		$where[]	= "o.postedDate >= ?";
		$params[]	= $_GET['from'];
	}
	if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to'] ?? ''))
	{
		$where[]	= "o.postedDate <= ?";
		$params[]	= $_GET['to'];
	}
	if (is_numeric($_GET['min'] ?? ''))
	{
		$where[]	= "o.award_amount >= ?";
		$params[]	= (float)$_GET['min'];
	}
	if (!empty($_GET['open']))
	{
		$where[]	= "o.responseDeadline <> '' AND LEFT(o.responseDeadline, 10) >= CURDATE()";
	}
	if (preg_match('/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/', $_GET['loc'] ?? '', $m))
	{
		$where[]	= "ROUND($lat, 2) = ? AND ROUND($lon, 2) = ?";
		$params[]	= round((float)$m[1], 2);
		$params[]	= round((float)$m[2], 2);
	}
	$w	= implode(' AND ', $where);

	$sorts	= array('posted' => 'o.postedDate', 'title' => 'o.title', 'type' => 'o.type', 'office' => OPP_OFFICE,
		'amount' => 'o.award_amount', 'awardee' => 'o.award_awardee', 'deadline' => 'o.responseDeadline',
		'setaside' => 'o.typeOfSetAside', 'place' => "CONCAT(o.placeOfPerformanceState, o.placeOfPerformanceCity)", 'sol' => 'o.solicitationNumber');
	$sort	= $sorts[$_GET['sort'] ?? ''] ?? 'o.postedDate';
	$dir	= (($_GET['dir'] ?? 'desc') === 'asc') ? 'ASC' : 'DESC';
	$per	= max(10, min(500, (int)($_GET['per'] ?? 50)));
	$page	= max(1, (int)($_GET['page'] ?? 1));

	$tot	= q($db, "SELECT COUNT(*) n, COALESCE(SUM(o.award_amount), 0) amt, SUM(o.type = 'Award Notice') awards,
			MIN(o.postedDate) first, MAX(o.postedDate) last ".OPP_FROM." WHERE $w", $params)[0];

	$rows	= q($db, "SELECT o.noticeId id, o.postedDate posted, o.title, o.type, o.solicitationNumber sol, ".OPP_OFFICE." office,
			o.award_amount amount, o.award_awardee awardee, o.award_date award_date, o.typeOfSetAside setaside,
			o.responseDeadline deadline, o.placeOfPerformanceCity p_city, ".OPP_STATE." p_state, o.uiLink link
		".OPP_FROM." WHERE $w ORDER BY $sort $dir, o.postedDate DESC, o.noticeId LIMIT $per OFFSET ".(($page - 1) * $per), $params);
	foreach ($rows as &$r)
	{
		$r['amount']	= num($r['amount']);
	}
	unset($r);

	$months	= q($db, "SELECT DATE_FORMAT(o.postedDate, '%Y-%m') m, o.type t, COUNT(*) n, COALESCE(SUM(o.award_amount), 0) amt
		".OPP_FROM." WHERE $w AND o.postedDate IS NOT NULL GROUP BY m, t ORDER BY m", $params);

	$points	= q($db, "SELECT ROUND($lat, 2) lat, ROUND($lon, 2) lon, COUNT(*) n, COALESCE(SUM(o.award_amount), 0) amt,
			MAX(".($basis === 'office' ? OPP_OFFICE : "CONCAT_WS(', ', NULLIF(o.placeOfPerformanceCity, ''), ".OPP_STATE.")").") label,
			MAX(o.placeOfPerformanceCity = '' OR gp.lat IS NULL) approx
		".OPP_FROM." WHERE $w AND $lat IS NOT NULL GROUP BY 1, 2 ORDER BY n DESC LIMIT 3000", $params);
	foreach ($points as &$p)
	{
		$p	= array((float)$p['lat'], (float)$p['lon'], (int)$p['n'], (float)$p['amt'], $p['label'], (int)$p['approx']);
	}
	unset($p);

	return array('total' => (int)$tot['n'], 'amount' => (float)$tot['amt'], 'awards' => (int)$tot['awards'],
		'first' => $tot['first'], 'last' => $tot['last'], 'page' => $page, 'per' => $per,
		'rows' => $rows, 'months' => $months, 'points' => $points);
}

function opp($db, $id)
{
	if (!preg_match('/^[A-Za-z0-9_-]{1,32}$/', $id))
	{
		fail(400, 'Bad id');
	}
	$rows	= q($db, "SELECT o.noticeId id, o.postedDate posted, o.title, o.type, o.solicitationNumber sol, ".OPP_OFFICE." office,
			o.department, o.award_amount amount, o.award_awardee awardee, o.award_date award_date, o.typeOfSetAside setaside,
			o.responseDeadline deadline, o.placeOfPerformanceCity p_city, o.placeOfPerformanceState p_state_name, o.city office_city,
			o.officeAddressZipcode office_zip, o.description summary, o.description_text text, o.uiLink link,
			o.primaryPOCfullName poc1, o.primaryPOCfullEmail poc1_email, o.primaryPOCphone poc1_phone,
			o.secondaryPOCfullName poc2, o.secondaryPOCfullEmail poc2_email, o.secondaryPOCphone poc2_phone, o.date_added added
		".OPP_FROM." WHERE o.noticeId = ?", array($id));
	if (!$rows)
	{
		fail(404, 'Not found');
	}
	$rows[0]['amount']	= num($rows[0]['amount']);
	return $rows[0];
}

/* ---------------- Dispatch (after the constants above are defined) ---------------- */

$action	= $_GET['action'] ?? '';
try
{
	switch ($action)
	{
		case 'contracts':	out(contracts($db), 300);
		case 'opp_meta':	out(opp_meta($db), 600);
		case 'opps':		out(opps($db), 120);
		case 'opp':		out(opp($db, (string)($_GET['id'] ?? '')), 600);
		default:		fail(400, 'Unknown action');
	}
} catch (Throwable $e)
{
	error_log('nasaprocurement api: '.$e->getMessage());
	fail(500, 'Query failed');
}

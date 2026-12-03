<?php
/*
 * Minimal Facebook Graph API client for posting to the NASA Procurement Page.
 * Credentials live in facebook_config.ini (page_id, page_token; not in git, chmod 600).
 * The token is sent in an Authorization header, never in a URL, so it can't end up in logs.
 */

const FB_GRAPH		= 'https://graph.facebook.com/v24.0/';
const FB_CONFIG		= __DIR__.'/facebook_config.ini';

function fb_config()
{
	static $c	= null;
	if ($c === null)
	{
		$c	= is_readable(FB_CONFIG) ? parse_ini_file(FB_CONFIG, false, INI_SCANNER_RAW) : false;
		if (!$c || empty($c['page_id']) || empty($c['page_token']))
		{
			throw new RuntimeException('facebook_config.ini is missing page_id or page_token');
		}
	}
	return $c;
}

/*
 * One Graph call. $fields is sent as multipart when it holds a CURLFile, else form-encoded.
 * Returns the decoded JSON; throws RuntimeException with Facebook's error message on failure.
 */
function fb_call($method, $path, $fields = array())
{
	$c	= fb_config();
	$ch	= curl_init(FB_GRAPH.ltrim($path, '/'));
	$opts	= array(
		CURLOPT_RETURNTRANSFER	=> true,
		CURLOPT_TIMEOUT		=> 120,
		CURLOPT_CONNECTTIMEOUT	=> 20,
		CURLOPT_HTTPHEADER	=> array('Authorization: OAuth '.$c['page_token']),
	);
	if ($method === 'POST')
	{
		$multipart		= (bool)array_filter($fields, function ($v) { return $v instanceof CURLFile; });
		$opts[CURLOPT_POST]	= true;
		$opts[CURLOPT_POSTFIELDS]	= $multipart ? $fields : http_build_query($fields);
	}
	curl_setopt_array($ch, $opts);
	$body	= curl_exec($ch);
	$code	= curl_getinfo($ch, CURLINFO_HTTP_CODE);
	$cerr	= curl_error($ch);
	curl_close($ch);

	if ($body === false)
	{
		throw new RuntimeException("Facebook request failed: $cerr");
	}
	$data	= json_decode($body, true);
	if ($code >= 400 || !is_array($data) || isset($data['error']))
	{
		$e	= $data['error'] ?? array();
		throw new RuntimeException('Facebook '.$code.': '.($e['message'] ?? substr((string)$body, 0, 200))
			.(isset($e['code']) ? ' (code '.$e['code'].(isset($e['error_subcode']) ? '/'.$e['error_subcode'] : '').')' : ''));
	}
	return $data;
}

//Text post, optionally with a link preview. Returns the post id.
function fb_post_text($message, $link = null)
{
	$fields	= array('message' => $message);
	if ($link)
	{
		$fields['link']	= $link;
	}
	$r	= fb_call('POST', fb_config()['page_id'].'/feed', $fields);
	return $r['id'] ?? '';
}

//Photo post with a caption. Returns the post id (falls back to the photo id).
function fb_post_photo($path, $caption)
{
	$r	= fb_call('POST', fb_config()['page_id'].'/photos', array(
		'source'	=> new CURLFile($path, 'image/png', basename($path)),
		'caption'	=> $caption,
		'published'	=> 'true',
	));
	return $r['post_id'] ?? ($r['id'] ?? '');
}

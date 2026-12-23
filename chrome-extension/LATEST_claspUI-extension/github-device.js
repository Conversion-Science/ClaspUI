'use strict';

(() => {
  const verificationUrl = 'https://github.com/login/device';

  function fault(code,message) {
    return Object.assign(new Error(message),{ code });
  }

  function configured(config) {
    return typeof config?.clientId === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(config.clientId) &&
      typeof config?.appSlug === 'string' && /^[a-z0-9][a-z0-9-]{0,98}$/.test(config.appSlug);
  }

  async function githubOAuth(fetcher, path, values) {
    let response;
    try {
      response = await fetcher('https://github.com' + path,{
        method:'POST', credentials:'omit', redirect:'error',
        headers:{ Accept:'application/json', 'Content-Type':'application/x-www-form-urlencoded' },
        body:new URLSearchParams(values), signal:AbortSignal.timeout(12000)
      });
    } catch {
      throw fault('GITHUB_DEVICE_UNAVAILABLE','Could not contact GitHub. Check your browser permission and connection, then retry.');
    }
    try { return await response.json(); } catch {
      throw fault('GITHUB_DEVICE_UNAVAILABLE','GitHub returned an unreadable sign-in response. Retry in ClaspUI.');
    }
  }

  function oauthFailure(reason) {
    if (reason === 'access_denied') return fault('GITHUB_DEVICE_DENIED','Start a new sign-in if you still want to connect your GitHub account.');
    if (['expired_token','incorrect_device_code','bad_verification_code'].includes(reason)) {
      return fault('GITHUB_DEVICE_EXPIRED','Start a new GitHub sign-in to get another code.');
    }
    if (reason === 'unverified_user_email') return fault('GITHUB_DEVICE_UNAVAILABLE','Verify your primary GitHub email address, then retry.');
    return fault('GITHUB_DEVICE_UNAVAILABLE','Confirm the ClaspUI GitHub App client ID and that Device Flow is enabled, then retry.');
  }

  async function start(config, fetcher = fetch, now = Date.now) {
    if (!configured(config)) throw fault('GITHUB_DEVICE_UNAVAILABLE','A ClaspUI GitHub App registration is required for account sign-in.');
    const result = await githubOAuth(fetcher,'/login/device/code',{ client_id:config.clientId });
    if (result?.error) throw oauthFailure(result.error);
    const lifetime = result?.expires_in;
    const seconds = result?.interval;
    if (typeof result?.device_code !== 'string' || !/^[A-Za-z0-9_-]{12,256}$/.test(result.device_code) ||
        typeof result.user_code !== 'string' || !/^[A-Z0-9-]{5,20}$/.test(result.user_code) ||
        result.verification_uri !== verificationUrl || !Number.isSafeInteger(lifetime) || lifetime < 1 || lifetime > 3600 ||
        !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 60) {
      throw fault('GITHUB_DEVICE_UNAVAILABLE','GitHub did not start a valid sign-in. Retry in ClaspUI.');
    }
    const interval = Math.max(seconds,5) * 1000;
    const expiresAt = now() + lifetime * 1000;
    return {
      device:{ secret:result.device_code, interval, expiresAt, nextAt:now() + interval },
      publicInfo:{ userCode:result.user_code, verificationUrl, expiresAt, delay:interval }
    };
  }

  async function poll(config, device, fetcher = fetch, now = Date.now) {
    if (!device || device.expiresAt <= now()) throw oauthFailure('expired_token');
    if (device.nextAt > now()) return { status:'pending',delay:device.nextAt - now() };
    const result = await githubOAuth(fetcher,'/login/oauth/access_token',{
      client_id:config.clientId, device_code:device.secret, grant_type:'urn:ietf:params:oauth:grant-type:device_code'
    });
    if (['authorization_pending','slow_down'].includes(result?.error)) {
      const extra = result.error === 'slow_down' ? 5000 : 0;
      const serverInterval = Number.isSafeInteger(result.interval) && result.interval <= 120 ? result.interval * 1000 : 0;
      device.interval = Math.max(device.interval + extra,serverInterval);
      device.nextAt = now() + device.interval;
      return { status:'pending',delay:device.interval };
    }
    if (result?.error) throw oauthFailure(result.error);
    if (typeof result?.access_token !== 'string' || !/^ghu_[A-Za-z0-9_]{16,256}$/.test(result.access_token)) {
      throw fault('GITHUB_DEVICE_UNAVAILABLE','GitHub did not return a GitHub App account grant. Check the app configuration.');
    }
    const lifetime = result.expires_in;
    if (lifetime !== undefined && (!Number.isSafeInteger(lifetime) || lifetime <= 0 || lifetime > 86400)) {
      throw fault('GITHUB_DEVICE_UNAVAILABLE','GitHub returned an invalid sign-in expiry. Try connecting again.');
    }
    const expiresAt = lifetime === undefined ? null : now() + lifetime * 1000;
    return { status:'connected', token:result.access_token, expiresAt };
  }

  const api = { configured,start,poll };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspGithubDevice = api;
})();

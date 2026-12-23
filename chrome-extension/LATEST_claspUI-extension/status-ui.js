'use strict';

(() => {
  const titles = {
    AUTH_REQUIRED:'Google connection needed',
    GOOGLE_API_ERROR:'Google could not complete the request',
    GOOGLE_EXTENSION_ID:'This unpacked build cannot connect to Google',
    GOOGLE_SIGN_IN_CANCELLED:'Google sign-in was canceled',
    GOOGLE_OAUTH_REDIRECT:'Google could not return to ClaspUI',
    GOOGLE_OAUTH_RESPONSE:'Google returned an unexpected sign-in response',
    GOOGLE_SCOPE_DENIED:'Apps Script permission needed',
    GOOGLE_API_DISABLED:'Apps Script API is disabled',
    GOOGLE_PROJECT_ACCESS:'Apps Script project access needed',
    GITHUB_CONNECT_REQUIRED:'Connect GitHub to open this repository',
    GITHUB_DISCONNECTED:'GitHub connection needed',
    GITHUB_AUTH:'GitHub connection expired or was rejected',
    GITHUB_SSO:'Organization sign-on required',
    GITHUB_RATE_LIMIT:'GitHub rate limit reached',
    GITHUB_REPO_ACCESS:'Repository access needed',
    GITHUB_APP_NOT_INSTALLED:'ClaspUI is not installed on your repositories',
    GITHUB_REF_UNAVAILABLE:'GitHub ref unavailable',
    GITHUB_ACCESS:'GitHub access unavailable',
    GITHUB_DEVICE_UNAVAILABLE:'Account sign-in is unavailable',
    GITHUB_DEVICE_DENIED:'GitHub sign-in was canceled',
    GITHUB_DEVICE_EXPIRED:'The GitHub sign-in code expired',
    GITHUB_DEVICE_PERMISSION:'Browser permission needed',
    SNAPSHOT_EXPIRED:'This snapshot expired',
    'MAP-EMBED':'The map did not open here',
    MAP_VIEW:'Could not display the snapshot'
  };

  function describe(code) {
    return typeof code === 'string' && Object.hasOwn(titles,code) ? titles[code] : 'Could not complete this action';
  }

  const api = { describe };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspStatus = api;
})();

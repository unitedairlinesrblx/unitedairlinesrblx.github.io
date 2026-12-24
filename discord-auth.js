(() => {
  const clientId = "1583929389215645789";
  const redirectUri = "https://unitedairlinesrblx.github.io/";
  const authorizeUrl = "https://discord.com/oauth2/authorize";
  const tokenUrl = "https://discord.com/api/v10/oauth2/token";
  const currentUserUrl = "https://discord.com/api/v10/users/@me";
  const issuer = "https://discord.com";
  const stateKey = "ua-ptfs.discord.oauth-state";
  const verifierKey = "ua-ptfs.discord.pkce-verifier";
  const accessTokenKey = "ua-ptfs.discord.access-token";
  const refreshTokenKey = "ua-ptfs.discord.refresh-token";
  const expiresAtKey = "ua-ptfs.discord.expires-at";
  const logoUrl = new URL("assets/discord-logo.png", document.baseURI).href;
  const authButtons = [...document.querySelectorAll("[data-discord-auth]")];
  let authPending = false;

  if (!authButtons.length) return;

  function showNotice(message, isError = false) {
    document.querySelector(".discord-auth-notice")?.remove();

    const notice = document.createElement("div");
    notice.className = "discord-auth-notice";
    notice.setAttribute("role", isError ? "alert" : "status");
    notice.textContent = message;
    document.body.append(notice);
    window.setTimeout(() => notice.remove(), 6500);
  }

  function createRandomValue() {
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function createCodeChallenge(verifier) {
    const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const bytes = new Uint8Array(digest);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function startSignIn() {
    if (!window.crypto?.subtle) {
      throw new Error("Secure Discord sign-in is unavailable in this browser.");
    }

    const state = createRandomValue();
    const verifier = createRandomValue();
    const challenge = await createCodeChallenge(verifier);

    sessionStorage.setItem(stateKey, state);
    sessionStorage.setItem(verifierKey, verifier);

    const url = new URL(authorizeUrl);
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "identify",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();

    window.location.assign(url.href);
  }

  function clearSession() {
    for (const key of [accessTokenKey, refreshTokenKey, expiresAtKey]) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  }

  function getStoredSessionValue(key) {
    const storedValue = localStorage.getItem(key);
    if (storedValue !== null) return storedValue;

    const previousValue = sessionStorage.getItem(key);
    if (previousValue !== null) localStorage.setItem(key, previousValue);
    return previousValue;
  }

  function saveTokens(tokens) {
    localStorage.setItem(accessTokenKey, tokens.access_token);
    if (typeof tokens.refresh_token === "string") {
      localStorage.setItem(refreshTokenKey, tokens.refresh_token);
    }
    localStorage.setItem(expiresAtKey, String(Date.now() + tokens.expires_in * 1000));
  }

  function renderSignedOut() {
    for (const button of authButtons) {
      const avatar = button.querySelector(".discord-header-logo");
      const label = button.querySelector(".discord-header-label");
      const compactLabel = button.querySelector(".discord-header-short");
      const action = button.querySelector(".discord-header-status");

      avatar.src = logoUrl;
      avatar.classList.remove("is-avatar");
      label.textContent = "Sign in with Discord";
      compactLabel.textContent = "Sign in";
      action.textContent = "";
      button.classList.remove("is-signed-in");
      button.dataset.authenticated = "false";
      button.setAttribute("aria-label", "Sign in with Discord");
      button.removeAttribute("title");
    }
  }

  function avatarUrl(user) {
    if (!/^\d+$/.test(user.id) || typeof user.avatar !== "string" || !/^[a-zA-Z0-9_]+$/.test(user.avatar)) {
      return logoUrl;
    }

    const extension = user.avatar.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${extension}?size=64`;
  }

  function renderSignedIn(user) {
    const displayName = user.global_name || user.username;
    const safeAvatar = avatarUrl(user);

    for (const button of authButtons) {
      const avatar = button.querySelector(".discord-header-logo");
      const label = button.querySelector(".discord-header-label");
      const compactLabel = button.querySelector(".discord-header-short");
      const action = button.querySelector(".discord-header-status");

      avatar.src = safeAvatar;
      avatar.classList.toggle("is-avatar", safeAvatar !== logoUrl);
      avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = logoUrl;
        avatar.classList.remove("is-avatar");
      };
      label.textContent = displayName;
      compactLabel.textContent = "Sign out";
      action.textContent = "Sign out";
      button.classList.add("is-signed-in");
      button.dataset.authenticated = "true";
      button.setAttribute("aria-label", `Signed in as ${displayName}. Activate to sign out.`);
      button.title = "Sign out of this browser session";
    }
  }

  async function requestCurrentUser(accessToken) {
    const response = await fetch(currentUserUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (response.status === 401) {
      const error = new Error("Your Discord access token expired.");
      error.status = 401;
      throw error;
    }
    if (!response.ok) {
      throw new Error("Could not load your Discord profile. Please try again.");
    }

    const user = await response.json();
    if (typeof user.id !== "string" || typeof user.username !== "string") {
      throw new Error("Discord returned an unexpected profile response.");
    }
    return user;
  }

  async function exchangeCode(code, verifier) {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });

    if (!response.ok) {
      throw new Error("Discord could not verify sign-in. Please try again.");
    }

    const tokens = await response.json();
    if (typeof tokens.access_token !== "string" || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0) {
      throw new Error("Discord returned an invalid sign-in response.");
    }
    return tokens;
  }

  async function refreshSession() {
    const refreshToken = getStoredSessionValue(refreshTokenKey);
    if (!refreshToken) {
      clearSession();
      throw new Error("Your Discord session expired. Please sign in again.");
    }

    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: refreshToken,
      }),
    });

    if (response.status === 400 || response.status === 401) {
      clearSession();
      throw new Error("Your Discord session expired. Please sign in again.");
    }
    if (!response.ok) {
      throw new Error("Could not refresh your Discord session. Please try again.");
    }

    const tokens = await response.json();
    if (typeof tokens.access_token !== "string" || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0) {
      throw new Error("Discord returned an invalid session refresh response.");
    }
    saveTokens(tokens);
    return tokens.access_token;
  }

  async function completeSignIn() {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const error = url.searchParams.get("error");
    if (!code && !error) return false;

    const returnedState = url.searchParams.get("state");
    const returnedIssuer = url.searchParams.get("iss");
    const expectedState = sessionStorage.getItem(stateKey);
    const verifier = sessionStorage.getItem(verifierKey);
    sessionStorage.removeItem(stateKey);
    sessionStorage.removeItem(verifierKey);
    window.history.replaceState(null, document.title, `${url.pathname}${url.hash}`);

    if (!expectedState || returnedState !== expectedState) {
      throw new Error("Discord sign-in could not be verified. Please try again.");
    }
    if (returnedIssuer !== issuer) {
      throw new Error("The sign-in response did not come from Discord.");
    }
    if (error) {
      showNotice(error === "access_denied" ? "Discord sign-in was cancelled." : "Discord sign-in was not completed.", error !== "access_denied");
      return true;
    }
    if (!code || !verifier) {
      throw new Error("Discord sign-in could not be completed. Please try again.");
    }

    const tokens = await exchangeCode(code, verifier);
    saveTokens(tokens);

    const user = await requestCurrentUser(tokens.access_token);
    renderSignedIn(user);
    showNotice(`Signed in to Discord as ${user.global_name || user.username}.`);
    return true;
  }

  async function restoreSession() {
    let accessToken = getStoredSessionValue(accessTokenKey);
    if (!accessToken) return;

    const expiresAt = Number(getStoredSessionValue(expiresAtKey));
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() + 60_000) {
      accessToken = await refreshSession();
    }

    let user;
    try {
      user = await requestCurrentUser(accessToken);
    } catch (error) {
      if (error.status !== 401) throw error;
      accessToken = await refreshSession();
      user = await requestCurrentUser(accessToken);
    }
    renderSignedIn(user);
  }

  async function beginSignIn() {
    if (authPending) return;

    authPending = true;
    authButtons.forEach((control) => { control.disabled = true; });
    try {
      await startSignIn();
    } catch (error) {
      console.error("Discord sign-in could not start:", error);
      showNotice(error instanceof Error ? error.message : "Discord sign-in could not start.", true);
      authButtons.forEach((control) => { control.disabled = false; });
      authPending = false;
    }
  }

  for (const button of authButtons) {
    button.addEventListener("click", async () => {
      if (button.dataset.authenticated === "true") {
        clearSession();
        renderSignedOut();
        showNotice("Signed out of Discord on this browser session.");
        return;
      }

      await beginSignIn();
    });
  }

  (async () => {
    try {
      const handlingCallback = await completeSignIn();
      if (handlingCallback) return;

      const url = new URL(window.location.href);
      if (url.searchParams.get("login") === "discord") {
        url.searchParams.delete("login");
        window.history.replaceState(null, document.title, `${url.pathname}${url.search}${url.hash}`);
        await beginSignIn();
        return;
      }

      await restoreSession();
    } catch (error) {
      console.error("Discord sign-in failed:", error);
      showNotice(error instanceof Error ? error.message : "Discord sign-in failed. Please try again.", true);
      authButtons.forEach((control) => { control.disabled = false; });
      authPending = false;
    }
  })();
})();

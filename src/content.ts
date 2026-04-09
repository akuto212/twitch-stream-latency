declare global {
  interface Window {
    chrome?: {
      runtime?: {
        getURL: (path: string) => string;
      };
    };
    __twitchStreamLatencyContentLoaded__?: boolean;
  }
}

(() => {
  if (window.__twitchStreamLatencyContentLoaded__) {
    return;
  }

  window.__twitchStreamLatencyContentLoaded__ = true;

  const runtime = window.chrome?.runtime;
  if (!runtime) {
    return;
  }

  const existingScript = document.getElementById("twitch-stream-latency-page-script");
  if (existingScript) {
    return;
  }

  const script = document.createElement("script");
  script.id = "twitch-stream-latency-page-script";
  script.src = runtime.getURL("page.js");
  script.async = false;

  const parent = document.head ?? document.documentElement;
  if (!parent) {
    return;
  }

  parent.appendChild(script);
  script.addEventListener("load", () => script.remove(), { once: true });
})();

export {};

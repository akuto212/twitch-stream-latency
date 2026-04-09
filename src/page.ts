type ReactFiberNode = {
  return?: ReactFiberNode | null;
  child?: ReactFiberNode | null;
  sibling?: ReactFiberNode | null;
  stateNode?: unknown;
  pendingProps?: unknown;
  memoizedProps?: unknown;
};

type MediaPlayerInstanceBase = {
  core?: {
    state?: {
      liveLatency?: number;
      ingestLatency?: number;
    };
    renderSurface?: {
      video?: {
        element?: () => HTMLVideoElement | null;
      };
    };
  };
  seekTo?: (time: number) => void;
  getPosition?: () => number;
};

type MediaPlayerInstanceWrapper = {
  playerInstance?: MediaPlayerInstanceBase;
};

type MediaPlayerNode = {
  props?: {
    mediaPlayerInstance?: MediaPlayerInstanceBase | MediaPlayerInstanceWrapper;
  };
};

type CurrentLiveStatus = {
  isLive?: boolean;
  isOffline?: boolean;
  isPlaying?: boolean;
  liveContentChannelLogin?: string;
};

type VideoInfo = {
  content?: {
    channelLogin?: string;
    type?: "live" | "vod";
  };
};

declare global {
  interface Window {
    __twitchStreamLatencyExtension__?: {
      destroy: () => void;
    };
  }
}

const ROOT_ID = "twitch-stream-latency-root";
const STYLE_ID = "twitch-stream-latency-style";
const TARGET_SELECTOR = ".stream-chat-header";
const HEADER_LABEL_SELECTOR = "#chat-room-header-label";
const PLAYER_SELECTORS = [
  ".persistent-player",
  ".video-player__default-player",
  '[data-a-target="player-overlay-click-handler"]',
];
const PLAYER_INFO_SELECTORS = [
  ".video-player__default-player",
  ".persistent-player",
];
const TOOLTIP_TEXT = "Stream delay. Click to refresh player.";

const STYLE_TEXT = `
#${ROOT_ID} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0.375rem 0.75rem;
  border: 0;
  background: transparent;
  color: #dedee3;
  font-size: 14px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition: transform 0.2s ease, color 0.2s ease;
}

#${ROOT_ID}:hover {
  color: #ffffff;
  transform: translateY(-1px);
}

#${ROOT_ID}:focus-visible {
  outline: 2px solid rgba(145, 71, 255, 0.8);
  outline-offset: 2px;
  border-radius: 999px;
}

#${ROOT_ID}[data-live="false"] {
  color: #adadb8;
}

#${ROOT_ID} .tsl-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #ff4d4d;
  flex: 0 0 auto;
}

#${ROOT_ID}[data-live="false"] .tsl-status-dot {
  background: #888888;
}

#${ROOT_ID} .tsl-playback-rate {
  color: rgba(222, 222, 227, 0.5);
  font-size: 11px;
  font-weight: 600;
}
`;

class ReactFiberUtils {
  static getReactInstance(
    element: Element | Node | null,
  ): ReactFiberNode | undefined {
    if (!element) {
      return undefined;
    }

    for (const key in element) {
      if (
        key.startsWith("__reactFiber$") ||
        key.startsWith("__reactInternalInstance$")
      ) {
        return (
          element as unknown as Record<string, ReactFiberNode | undefined>
        )[key];
      }
    }

    return undefined;
  }

  static findReactParents(
    node: ReactFiberNode | null | undefined,
    predicate: (candidate: ReactFiberNode | null | undefined) => boolean,
    maxDepth = 15,
    depth = 0,
  ): ReactFiberNode | null {
    let success = false;

    try {
      success = predicate(node);
    } catch {
      success = false;
    }

    if (success && node) {
      return node;
    }

    if (!node || depth > maxDepth) {
      return null;
    }

    return this.findReactParents(node.return, predicate, maxDepth, depth + 1);
  }

  static findReactChildren(
    node: ReactFiberNode | null | undefined,
    predicate: (candidate: ReactFiberNode | null | undefined) => boolean,
    maxDepth = 15,
    depth = 0,
  ): ReactFiberNode | null {
    let success = false;

    try {
      success = predicate(node);
    } catch {
      success = false;
    }

    if (success && node) {
      return node;
    }

    if (!node || depth > maxDepth) {
      return null;
    }

    return (
      this.findReactChildren(node.child, predicate, maxDepth, depth + 1) ??
      this.findReactChildren(node.sibling, predicate, maxDepth, depth + 1)
    );
  }
}

class StreamLatencyExtension {
  private root: HTMLButtonElement | null = null;
  private latencyText: HTMLSpanElement | null = null;
  private playbackRateText: HTMLSpanElement | null = null;
  private observer: MutationObserver | null = null;
  private syncQueued = false;
  private intervalId: number | null = null;
  private currentVideo: HTMLVideoElement | null = null;

  private readonly handleRateChange = () => {
    this.render();
  };

  private readonly handleClick = () => {
    this.resetPlayer();
    window.setTimeout(() => this.render(), 250);
  };

  start() {
    this.injectStyles();
    this.sync();

    this.observer = new MutationObserver(() => this.queueSync());
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    this.intervalId = window.setInterval(() => this.sync(), 1000);
  }

  destroy() {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }

    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }

    this.detachVideoListener();
    this.restoreHeaderLabel();
    this.root?.remove();
    this.root = null;
  }

  private queueSync() {
    if (this.syncQueued) {
      return;
    }

    this.syncQueued = true;
    window.requestAnimationFrame(() => {
      this.syncQueued = false;
      this.sync();
    });
  }

  private sync() {
    if (!this.isSupportedLocation()) {
      this.detachVideoListener();
      this.restoreHeaderLabel();
      this.root?.remove();
      this.root = null;
      return;
    }

    this.ensureMounted();
    this.attachVideoListener();
    this.render();
  }

  private ensureMounted() {
    const target = document.querySelector<HTMLElement>(TARGET_SELECTOR);
    if (!target) {
      this.root?.remove();
      this.root = null;
      return;
    }

    const headerLabel = document.querySelector<HTMLElement>(
      HEADER_LABEL_SELECTOR,
    );
    if (headerLabel && headerLabel.dataset.tslOriginalDisplay === undefined) {
      headerLabel.dataset.tslOriginalDisplay = headerLabel.style.display;
      headerLabel.style.display = "none";
    }

    if (this.root && this.root.parentElement !== target) {
      target.appendChild(this.root);
      return;
    }

    if (this.root) {
      return;
    }

    this.root = document.createElement("button");
    this.root.id = ROOT_ID;
    this.root.type = "button";
    this.root.title = TOOLTIP_TEXT;
    this.root.setAttribute("aria-label", TOOLTIP_TEXT);
    this.root.addEventListener("click", this.handleClick);

    const statusDot = document.createElement("span");
    statusDot.className = "tsl-status-dot";

    this.latencyText = document.createElement("span");
    this.latencyText.className = "tsl-latency-text";

    this.playbackRateText = document.createElement("span");
    this.playbackRateText.className = "tsl-playback-rate";

    this.root.append(statusDot, this.latencyText, this.playbackRateText);
    target.appendChild(this.root);
  }

  private render() {
    if (!this.root || !this.latencyText || !this.playbackRateText) {
      return;
    }

    const videoInfo = this.getVideoInfo();
    const liveStatus = this.getCurrentLiveStatus();
    const isVod = videoInfo?.content?.type === "vod";
    const isBroadcasterLive = Boolean(
      liveStatus?.isLive && !liveStatus?.isOffline,
    );
    const isLive = !isVod && isBroadcasterLive;
    const latency = isLive ? this.getLatency() : undefined;

    this.root.dataset.live = String(isLive);
    this.latencyText.textContent = isLive
      ? `Latency: ${this.formatLatency(latency)}`
      : "OFFLINE";

    const playbackRate = this.currentVideo?.playbackRate ?? 1;
    this.playbackRateText.textContent =
      isLive &&
      Number.isFinite(playbackRate) &&
      Math.abs(playbackRate - 1) > 0.001
        ? `(${playbackRate.toFixed(2)}x)`
        : "";
  }

  private formatLatency(latency: number | undefined) {
    if (!isFiniteNumber(latency) || latency < 0) {
      return "Loading...";
    }

    return `${latency.toFixed(2)}s`;
  }

  private attachVideoListener() {
    const nextVideo =
      this.getMediaPlayerInstance()?.core?.renderSurface?.video?.element?.() ??
      null;
    if (nextVideo === this.currentVideo) {
      return;
    }

    this.detachVideoListener();
    this.currentVideo = nextVideo;
    this.currentVideo?.addEventListener("ratechange", this.handleRateChange);
  }

  private detachVideoListener() {
    this.currentVideo?.removeEventListener("ratechange", this.handleRateChange);
    this.currentVideo = null;
  }

  private resetPlayer() {
    const player = this.getMediaPlayerInstance();
    const currentPosition = player?.getPosition?.();
    const ingestLatency = player?.core?.state?.ingestLatency;

    if (
      !player?.seekTo ||
      !isFiniteNumber(currentPosition) ||
      !isFiniteNumber(ingestLatency) ||
      ingestLatency < 0
    ) {
      return;
    }

    player.seekTo(currentPosition + ingestLatency);
  }

  private getLatency() {
    return this.getMediaPlayerInstance()?.core?.state?.liveLatency;
  }

  private getMediaPlayerInstance(): MediaPlayerInstanceBase | undefined {
    const mediaPlayer = this.getMediaPlayerNode()?.props?.mediaPlayerInstance;
    if (!mediaPlayer) {
      return undefined;
    }

    if (isMediaPlayerWrapper(mediaPlayer) && mediaPlayer.playerInstance) {
      return mediaPlayer.playerInstance;
    }

    return mediaPlayer as MediaPlayerInstanceBase;
  }

  private getMediaPlayerNode(): MediaPlayerNode | undefined {
    const predicate = (node: ReactFiberNode | null | undefined) =>
      Boolean(
        (node?.stateNode as MediaPlayerNode | undefined)?.props
          ?.mediaPlayerInstance,
      );

    for (const selector of PLAYER_SELECTORS) {
      const element = document.querySelector(selector);
      const reactInstance = ReactFiberUtils.getReactInstance(element);

      if (!reactInstance) {
        continue;
      }

      const childMatch = ReactFiberUtils.findReactChildren(
        reactInstance,
        predicate,
        200,
      );
      const childNode = childMatch?.stateNode as MediaPlayerNode | undefined;
      if (childNode?.props?.mediaPlayerInstance) {
        return childNode;
      }

      const parentMatch = ReactFiberUtils.findReactParents(
        reactInstance,
        predicate,
        200,
      );
      const parentNode = parentMatch?.stateNode as MediaPlayerNode | undefined;
      if (parentNode?.props?.mediaPlayerInstance) {
        return parentNode;
      }
    }

    return undefined;
  }

  private getCurrentLiveStatus(): CurrentLiveStatus | undefined {
    const predicate = (node: ReactFiberNode | null | undefined) => {
      const props = node?.stateNode as
        | { props?: CurrentLiveStatus }
        | undefined;
      return Boolean(
        props?.props?.isOffline !== undefined &&
        props.props?.isPlaying !== undefined &&
        props.props?.liveContentChannelLogin,
      );
    };

    for (const selector of PLAYER_INFO_SELECTORS) {
      const element = document.querySelector(selector);
      const reactInstance = ReactFiberUtils.getReactInstance(element);
      const match = ReactFiberUtils.findReactChildren(
        reactInstance,
        predicate,
        100,
      );
      const props = (
        match?.stateNode as { props?: CurrentLiveStatus } | undefined
      )?.props;

      if (props) {
        return props;
      }
    }

    return undefined;
  }

  private getVideoInfo(): VideoInfo | undefined {
    const predicate = (node: ReactFiberNode | null | undefined) => {
      const props = node?.stateNode as { props?: VideoInfo } | undefined;
      return Boolean(
        props?.props?.content?.channelLogin !== undefined &&
        props.props?.content?.type !== undefined,
      );
    };

    for (const selector of PLAYER_INFO_SELECTORS) {
      const element = document.querySelector(selector);
      const reactInstance = ReactFiberUtils.getReactInstance(element);
      const match = ReactFiberUtils.findReactChildren(
        reactInstance,
        predicate,
        100,
      );
      const props = (match?.stateNode as { props?: VideoInfo } | undefined)
        ?.props;

      if (props) {
        return props;
      }
    }

    return undefined;
  }

  private restoreHeaderLabel() {
    const headerLabel = document.querySelector<HTMLElement>(
      HEADER_LABEL_SELECTOR,
    );
    if (!headerLabel || headerLabel.dataset.tslOriginalDisplay === undefined) {
      return;
    }

    headerLabel.style.display = headerLabel.dataset.tslOriginalDisplay;
    delete headerLabel.dataset.tslOriginalDisplay;
  }

  private injectStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    document.head?.appendChild(style);
  }

  private isSupportedLocation() {
    const { pathname } = window.location;
    return !pathname.includes("/popout/") && !pathname.includes("/embed/");
  }
}

function isFiniteNumber(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isMediaPlayerWrapper(
  value: MediaPlayerInstanceBase | MediaPlayerInstanceWrapper,
): value is MediaPlayerInstanceWrapper {
  return "playerInstance" in value;
}

(() => {
  window.__twitchStreamLatencyExtension__?.destroy();

  const extension = new StreamLatencyExtension();
  extension.start();

  window.__twitchStreamLatencyExtension__ = {
    destroy: () => extension.destroy(),
  };
})();

export {};

/**
 * Google AdSense H5 Games Ads (Ad Placement API) integration wrapper.
 * Set VITE_ADSENSE_PUB_ID="ca-pub-XXXXXXXXXXXXXXXX" in your deployment environment
 * once your domain is approved for Google H5 Games Ads to serve live rewarded video ads.
 */

declare global {
  interface Window {
    adsbygoogle?: unknown[];
    adConfig?: (opts: {
      preloadAdBreaks?: 'on' | 'auto';
      sound?: 'on' | 'off';
      onReady?: () => void;
    }) => void;
    adBreak?: (opts: {
      type: 'reward' | 'next' | 'start' | 'pause' | 'browse';
      name: string;
      beforeAd?: () => void;
      afterAd?: () => void;
      beforeReward?: (showAdFn: () => void) => void;
      adDismissed?: () => void;
      adViewed?: () => void;
      adBreakDone?: (placementInfo: { breakStatus: string }) => void;
    }) => void;
  }
}

const ADSENSE_PUB_ID = (import.meta.env.VITE_ADSENSE_PUB_ID as string | undefined)?.trim() || '';

let scriptLoaded = false;

export function isLiveAdSenseConfigured(): boolean {
  return ADSENSE_PUB_ID.startsWith('ca-pub-');
}

export function initH5GamesAds(): void {
  if (!isLiveAdSenseConfigured() || scriptLoaded || typeof document === 'undefined') return;
  scriptLoaded = true;

  window.adsbygoogle = window.adsbygoogle || [];
  window.adBreak =
    window.adBreak ||
    function (o) {
      window.adsbygoogle!.push(o);
    };
  window.adConfig =
    window.adConfig ||
    function (o) {
      window.adsbygoogle!.push(o);
    };

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
    ADSENSE_PUB_ID
  )}`;
  script.crossOrigin = 'anonymous';
  script.setAttribute('data-ad-frequency-hint', '30s');
  script.onload = () => {
    window.adConfig?.({
      preloadAdBreaks: 'on',
      sound: 'on',
    });
  };
  document.head.appendChild(script);
}

export interface RewardedAdOutcome {
  rewarded: boolean;
  reason: 'viewed' | 'dismissed' | 'unavailable';
}

/**
 * Triggers a live Google H5 Games rewarded video ad if configured.
 * Resolves with `{ rewarded: true }` ONLY when Google invokes `adViewed()`.
 */
export function showLiveRewardedAd(): Promise<RewardedAdOutcome> {
  return new Promise((resolve) => {
    if (!isLiveAdSenseConfigured() || typeof window.adBreak !== 'function') {
      resolve({ rewarded: false, reason: 'unavailable' });
      return;
    }

    let settled = false;
    const finish = (outcome: RewardedAdOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    try {
      window.adBreak({
        type: 'reward',
        name: 'extra_daily_shift',
        beforeReward(showAdFn) {
          showAdFn();
        },
        adViewed() {
          finish({ rewarded: true, reason: 'viewed' });
        },
        adDismissed() {
          finish({ rewarded: false, reason: 'dismissed' });
        },
        adBreakDone(info) {
          if (!settled) {
            finish({
              rewarded: false,
              reason: info?.breakStatus === 'dismissed' ? 'dismissed' : 'unavailable',
            });
          }
        },
      });
    } catch {
      finish({ rewarded: false, reason: 'unavailable' });
    }
  });
}

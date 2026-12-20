import type { Href, useRouter } from "expo-router";

type Router = ReturnType<typeof useRouter>;

export function navigateBackOrFallback(router: Router, fallbackHref: Href) {
  if (router.canGoBack()) {
    router.back();
    return;
  }

  router.push(fallbackHref);
}

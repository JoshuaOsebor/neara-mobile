const { app: appConfig } = require("../config/env");
const { RouteCache } = require("./routeCache");

const publicStoreCache = new RouteCache({
  maxEntries: 250,
  ttlMs: appConfig.routeCacheTtlMs,
});

const publicProductCache = new RouteCache({
  maxEntries: 300,
  ttlMs: appConfig.routeCacheTtlMs,
});

const searchCache = new RouteCache({
  maxEntries: 300,
  ttlMs: appConfig.routeCacheTtlMs,
});

function invalidatePublicStoreCaches() {
  publicStoreCache.clear();
}

function invalidateSearchCache() {
  searchCache.clear();
}

function invalidatePublicProductCaches() {
  publicProductCache.clear();
}

function invalidatePublicReadCaches() {
  invalidatePublicStoreCaches();
  invalidatePublicProductCaches();
  invalidateSearchCache();
}

module.exports = {
  invalidatePublicProductCaches,
  invalidatePublicReadCaches,
  invalidatePublicStoreCaches,
  publicProductCache,
  invalidateSearchCache,
  publicStoreCache,
  searchCache,
};

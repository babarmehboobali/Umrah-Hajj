'use strict';
// Pure configuration adapter. It never writes files, invokes a build, or touches secrets.
const brand = require('./brand.json');
const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
function withLaunchBranding(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new TypeError('Expected resolved Expo config');
  const id = config.android?.package;
  if (id !== brand.package && id !== `${brand.package}.qa`) {
    throw new Error(`Wrong or unresolved app package for ${brand.id}; inspect configuration before integration.`);
  }
  if (config.plugins != null && !Array.isArray(config.plugins)) throw new TypeError('Expected plugins array');
  const asset = (name) => `${brand.assets}/${name}`;
  const visual = { image: asset('splash-icon.png'), backgroundColor: brand.backgroundColor,
    imageWidth: brand.imageWidth, resizeMode: 'contain' };
  const dark = (old) => ({ ...(old || {}), image: visual.image, backgroundColor: visual.backgroundColor });
  const style = (old) => ({ ...(old || {}), ...visual, dark: dark(old?.dark) });
  const plugins = [...(config.plugins || [])];
  const matches = plugins.map((p, i) => ({p, i})).filter(({p}) =>
    p === 'expo-splash-screen' || (Array.isArray(p) && p[0] === 'expo-splash-screen'));
  if (matches.length > 1) throw new Error('Duplicate expo-splash-screen entries; resolve existing ownership first.');
  const original = matches.length ? matches[0].p : null;
  const opts = Array.isArray(original) ? (original[1] || {}) : {};
  if (typeof opts !== 'object' || Array.isArray(opts)) throw new TypeError('Invalid splash plugin options');
  const next = { ...style(opts), enableFullScreenImage_legacy: false };
  for (const platform of ['android', 'ios']) {
    if (own(opts, platform)) next[platform] = { ...style(opts[platform]), ...(platform === 'ios' ? { enableFullScreenImage_legacy: false } : {}) };
  }
  const plugin = ['expo-splash-screen', next];
  if (matches.length) plugins[matches[0].i] = plugin;
  else plugins.push(plugin);
  const icon = asset('icon.png');
  // A background image would override backgroundColor. Retain unrelated adaptive options.
  const { backgroundImage: oldBackgroundImage, ...adaptive } = config.android?.adaptiveIcon || {};
  const android = { ...config.android, icon, adaptiveIcon: { ...adaptive,
    foregroundImage: asset('adaptive-foreground.png'),
    monochromeImage: asset('adaptive-monochrome.png'), backgroundColor: brand.backgroundColor } };
  const ios = { ...config.ios, icon };
  const out = { ...config, icon, android, ios, plugins };
  // Replace legacy appearance fields only when the old config contains them. No competing legacy image.
  for (const target of [out, android, ios]) {
    if (own(target, 'splash')) {
      const prior = target.splash;
      if (prior && typeof prior === 'object' && !Array.isArray(prior)) {
        const { image, backgroundColor, resizeMode, dark: oldDark, imageWidth, ...other } = prior;
        target.splash = { ...other, image: visual.image, backgroundColor: visual.backgroundColor, resizeMode: 'contain' };
        if (oldDark && typeof oldDark === 'object') target.splash.dark = dark(oldDark);
      }
    }
  }
  return out;
}
module.exports = { withLaunchBranding };

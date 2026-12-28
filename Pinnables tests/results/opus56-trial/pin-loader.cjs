let plugin;
module.exports = function (code) {
  const { pinnables } = require("./pin-plugin.cjs");
  plugin ??= pinnables({ includeProduction: true });
  const out = plugin.transform(code, this.resourcePath);
  return out ? out.code : code;
};

// Wraps app.json. Push notifications need Firebase's google-services.json; the build writes it
// from a GitHub secret. Without that file the app still builds and works, just without push.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const hasFirebase = fs.existsSync(path.join(__dirname, 'google-services.json'));
  return {
    ...config,
    android: {
      ...config.android,
      ...(hasFirebase ? { googleServicesFile: './google-services.json' } : {}),
    },
  };
};

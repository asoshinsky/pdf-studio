// Microsoft Store package (.appx). Same app as the installer, plus the Store identity from Partner Center
// and the .pdf file association that the package manifest registers (the installer does this in installer.nsh).
// Built by the release workflow: electron-builder --win appx --config electron-builder.store.js
const base = require('./package.json').build;
module.exports = {
  ...base,
  fileAssociations: [{ext: 'pdf', name: 'pdf', description: 'PDF document'}],
  appx: {
    identityName: 'asoshinsky.PlainPDF',
    publisher: 'CN=C99B29F7-7E9D-4951-AA57-98192FAD4B17',
    publisherDisplayName: 'asoshinsky',
    applicationId: 'PlainPDF',
    displayName: 'Plain PDF',
    backgroundColor: 'transparent',   // icons carry their own rounded tile (unplated taskbar variants in build/appx)
    languages: ['en-US'],
    minVersion: '10.0.17763.0',
    maxVersionTested: '10.0.26100.0',
    artifactName: 'Plain-PDF-${version}-for-Microsoft-Store.${ext}'
  },
  publish: null
};

const AdmZip = require('adm-zip');

// Replaces `extract-zip`, which has unpatched path-traversal advisories. adm-zip rejects entries that resolve
// outside the target directory and writes symlink entries as plain files instead of creating links.
const extractZip = (zipFilePath, { dir }) => {
  return new Promise((resolve, reject) => {
    const zip = new AdmZip(zipFilePath);
    zip.extractAllToAsync(dir, true, false, (error) => (error ? reject(error) : resolve()));
  });
};

module.exports = { extractZip };

const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { extractZip } = require('./zip');

describe('extractZip', () => {
  let workDir;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-zip-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  const writeZip = (build) => {
    const zip = new AdmZip();
    build(zip);
    const zipPath = path.join(workDir, 'test.zip');
    zip.writeZip(zipPath);
    return zipPath;
  };

  it('extracts nested files into the target directory', async () => {
    const zipPath = writeZip((zip) => {
      zip.addFile('collection/bruno.json', Buffer.from('{"name":"c"}'));
      zip.addFile('collection/requests/get.bru', Buffer.from('meta {}'));
    });
    const dir = path.join(workDir, 'out');
    fs.mkdirSync(dir);

    await extractZip(zipPath, { dir });

    expect(fs.readFileSync(path.join(dir, 'collection/bruno.json'), 'utf8')).toBe('{"name":"c"}');
    expect(fs.existsSync(path.join(dir, 'collection/requests/get.bru'))).toBe(true);
  });

  it('does not write entries outside the target directory', async () => {
    const zipPath = writeZip((zip) => {
      zip.addFile('../escaped.txt', Buffer.from('escaped'));
    });
    const dir = path.join(workDir, 'out');
    fs.mkdirSync(dir);

    await extractZip(zipPath, { dir }).catch(() => {});

    expect(fs.existsSync(path.join(workDir, 'escaped.txt'))).toBe(false);
  });
});

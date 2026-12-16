const { execFileSync } = require('node:child_process');

const year = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Cancun', year: 'numeric' });

// Newest first, using committer dates. Rebuilding a revision, even after New
// Year, should identify the same source. Side-branch commits count only at merge.
function buildVersion(timestamps) {
  const years = timestamps.map(seconds => year.format(Number(seconds) * 1000));
  const ordinal = years.filter(value => value === years[0]).length;
  return `${years[0]}.${String(ordinal).padStart(3, '0')}`;
}

if (require.main === module) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    throw new Error('The HausIn version requires a full Git checkout. Shallow history can produce duplicate numbers.');
  }
  const sha = git('rev-parse', '--verify', 'HEAD');
  const history = git('log', '--first-parent', '--format=%ct', sha).split('\n');
  process.env.REACT_APP_BUILD_VERSION = buildVersion(history);
  process.env.REACT_APP_BUILD_COMMIT = sha;
  process.env.REACT_APP_BUILD_TIME = String(Date.now());
  console.log(`HausIn v${process.env.REACT_APP_BUILD_VERSION} (${sha})`);
  require('react-scripts/scripts/build');
}

module.exports = buildVersion;

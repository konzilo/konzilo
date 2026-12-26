// What `konzilo run` says of what its script made that the site's folder could not take as it was made,
// since a name there stood in the way (give-back.js): a folder where a file was to be, or a file where a
// folder was, and two names that the folder's file system takes for one, as a Mac's takes `Report.txt`
// and `report.txt`. None of it was changed there meanwhile, so that to run the script again changes
// nothing until the person has.

const those = (list, words) => list.map(words).join(', ');

// The lines for `script`, of `twins`, `stands` and `names` as giveBack() gives them.
export function saidInTheWay(script, { twins, stands, names }) {
  const [folders, files] = ['folder', 'file'].map((is) => stands.filter((one) => one.is === is));
  const lines = [];
  if (folders.length > 0) lines.push(`left these folders of the site's as they are, with all they hold, and did not give back the file that ${script} made in the place of each; if a file is to stand there, remove the folder yourself, and run ${script} again: ${those(folders, ({ path }) => path)}`);
  if (files.length > 0) lines.push(`left these files of the site's as they are, and did not give back the folder that ${script} made in the place of each; if a folder is to stand there, remove the file yourself, and run ${script} again: ${those(files, ({ path }) => path)}`);
  if (twins.length > 0) lines.push(`did not give back these new files, since the site's folder takes the name of each for that of another file there; have ${script} give them names of their own, and run it again: ${those(twins, ({ path, as }) => `${path} (taken for ${as})`)}`);
  if (names.length > 0) lines.push(`gave back what is in these, but they keep the names they had, since the site's folder takes the new name for the old; rename them there yourself: ${those(names, ({ path, is }) => `${is} (${script} named it ${path})`)}`);
  return lines;
}

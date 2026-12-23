// The image each service of a site's Compose project runs, by its digest, as the site's Compose
// files name it: from its containers, the ones that ran once and stopped among them, but not those a
// command ran on the side. `shell(script)` runs a script where the site's Docker is and gives what it
// wrote; `docker ps` itself would leave the digest out of an image that has a tag.
export async function runningIn(project, shell) {
  const said = await shell(`docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}} {{.Config.Image}}' $(docker ps --all --quiet --filter label=com.docker.compose.project=${project} --filter label=com.docker.compose.oneoff=False)`);
  return Object.fromEntries(said.trim().split('\n').map((line) => line.split(' ')));
}

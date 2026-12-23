// What each service of a site's Compose project runs, and how it stands: { service: { image, status, exit,
// health } }, its image by its digest, as the site's Compose files name it, its container's status, such
// as `running`, `exited` or `restarting`, the code it last ended with, and `healthy` or `unhealthy`,
// null where it has no health check. The containers that ran once and stopped are among them, but not
// those a command ran on the side. `shell(script)` runs a script where the site's Docker is and gives
// what it wrote; `docker ps` itself would leave the digest out of an image that has a tag.
const SAYS = '{{index .Config.Labels "com.docker.compose.service"}} {{.Config.Image}} {{.State.Status}} {{.State.ExitCode}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}';

export async function runningIn(project, shell) {
  const said = await shell(`docker inspect --format '${SAYS}' $(docker ps --all --quiet --filter label=com.docker.compose.project=${project} --filter label=com.docker.compose.oneoff=False)`);
  return Object.fromEntries(said.trim().split('\n').map((line) => {
    const [service, image, status, exit, health] = line.split(' ');
    return [service, { image, status, exit: Number(exit), health: health === '-' ? null : health }];
  }));
}

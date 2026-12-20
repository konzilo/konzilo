// What the gate reads of the machine (scripts/gate-host.js), from what macOS's own commands
// print: gauges apart from counters, rates per second by the machine's own page size, a missing
// reading apart from a zero, and a process that started again apart from a counter that fell; and
// what the kernel of Docker's machine said of memory kills and crashes, from the log Docker
// Desktop keeps of it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { containersOf, kernelLinesOf, processesOf, sampleOf, swapOf, vmStatOf } from '../scripts/gate-host.js';

const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                   176445.
Pages active:                                 549072.
Pages inactive:                               521454.
Pages speculative:                             30774.
Pages throttled:                                   0.
Pages wired down:                             160313.
Pages purgeable:                                8315.
"Translation faults":                      195062718.
Pages copy-on-write:                        11162572.
Pages zero filled:                         131075609.
Pages reactivated:                           8269026.
Pages purged:                                2696658.
File-backed pages:                            535970.
Anonymous pages:                              565330.
Pages stored in compressor:                   220490.
Pages occupied by compressor:                  79249.
Decompressions:                              6310345.
Compressions:                                8210933.
Pageins:                                     6760047.
Pageouts:                                     129326.
Swapins:                                           0.
Swapouts:                                          0.
`;

const PS = [
  '  347     1 7340032 1:02:03.45 /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/FSEvents.framework/Versions/A/Support/fseventsd',
  '37953 37952 9437184 600:00.00 /System/Library/Frameworks/Virtualization.framework/Versions/A/XPCServices/com.apple.Virtualization.VirtualMachine.xpc/Contents/MacOS/com.apple.Virtualization.VirtualMachine',
  '  888   785 168400 5:42.00 /Applications/Docker.app/Contents/MacOS/com.docker.backend',
  ' 4999  4000  51200 0:01.00 node --test --test-concurrency=1 --test-timeout=1200000 acceptance/a.test.js acceptance/compose.test.js',
  ' 5000  4999 204800 0:30.00 /opt/homebrew/Cellar/node/26.15.1/bin/node --stack-trace-limit=10 --test-isolation=process --node-snapshot /private/var/folders/x/konzilo-gate-1/here/acceptance/compose.test.js',
  ' 5001  5000 307200 0:10.00 /Users/someone/Library/Caches/ms-playwright/chromium_headless_shell-1200/chrome-mac/headless_shell --type=renderer --secret-flag=abc',
  '  600     1 409600 2:00.00 /System/Library/Frameworks/CoreServices.framework/Frameworks/Metadata.framework/Versions/A/Support/mds_stores',
  '  700     1 921600 0:05.00 /Applications/Safari.app/Contents/MacOS/Safari --with private-arguments',
].join('\n');

test('reads vm_stat\'s pages by the page size it names, its gauges apart from its counters', () => {
  const read = vmStatOf(VM_STAT);
  assert.equal(read.pageSize, 16384);
  assert.deepEqual(read.gauges, { free: 176445, active: 549072, inactive: 521454, speculative: 30774, wired: 160313, compressor: 79249, compressed: 220490 });
  assert.deepEqual(read.counters, { compressions: 8210933, decompressions: 6310345, pageins: 6760047, pageouts: 129326, swapins: 0, swapouts: 0 });
});

test('reads the swap in use and allocated, in mebibytes', () => {
  assert.deepEqual(swapOf('total = 10240.00M  used = 8908.50M  free = 1331.50M  (encrypted)'), { totalMiB: 10240, usedMiB: 8908.5 });
  assert.deepEqual(swapOf('total = 0.00M  used = 0.00M  free = 0.00M  (encrypted)'), { totalMiB: 0, usedMiB: 0 });
  assert.equal(swapOf(''), null);
});

test('groups the processes that weigh on a gate, finds the acceptance file running and its engines, and keeps no argument', () => {
  const read = processesOf(PS);
  assert.deepEqual(read.file, 'acceptance/compose.test.js');
  assert.equal(read.worker, 5000);
  assert.deepEqual(read.engines, ['chromium']);
  assert.deepEqual(read.groups.fseventsd, { count: 1, rssMiB: 7168, pids: { 347: 3723.45 } });
  assert.deepEqual(read.groups['docker-vm'], { count: 1, rssMiB: 9216, pids: { 37953: 36000 } });
  assert.deepEqual(read.groups.docker.pids, { 888: 342 });
  assert.deepEqual(read.groups.node, { count: 2, rssMiB: 250, pids: { 4999: 1, 5000: 30 } });
  assert.deepEqual(read.groups.chromium, { count: 1, rssMiB: 300, pids: { 5001: 10 } });
  assert.deepEqual(read.groups.spotlight.pids, { 600: 120 });
  assert.deepEqual(read.others.map(({ name, rssMiB }) => [name, rssMiB]), [['Safari', 900]]);
  assert.doesNotMatch(JSON.stringify(read), /secret-flag|private-arguments/);
});

test('gives rates per second from two samples, and no rate where a counter fell or a process started again', () => {
  const first = sampleOf({ at: new Date('2026-12-20T10:00:00Z'), vmStat: vmStatOf(VM_STAT), swap: swapOf('total = 8192.00M  used = 7400.00M  free = 792.00M'), pressure: 1, processes: processesOf(PS), diskFreeBytes: 474e9, context: { commit: 'c4a1f3b6', phase: 'acceptance' } });
  assert.equal(first.record.rates, null, 'no rate from a first sample');
  assert.equal(first.record.gauges.pressure, 'normal');
  assert.equal(first.record.gauges.compressorMiB, 1238.27);
  assert.equal(first.record.file, 'acceptance/compose.test.js');
  assert.equal(first.record.commit, 'c4a1f3b6');
  assert.deepEqual(first.record.missing, { containers: 'not read' });

  // Ten seconds on: 6,400 pages compressed, 640 swapped out, fseventsd at half a core, the VM
  // restarted under another process, and a decompression counter that fell.
  const later = VM_STAT.replace('Compressions:                                8210933.', 'Compressions:                                8217333.')
    .replace('Swapouts:                                          0.', 'Swapouts:                                        640.')
    .replace('Decompressions:                              6310345.', 'Decompressions:                                 10.');
  const ps = PS.replace('1:02:03.45 /System', '1:02:08.45 /System').replace('37953 37952 9437184 600:00.00', '40000 37952 1048576 0:02.00');
  const second = sampleOf({ at: new Date('2026-12-20T10:00:10Z'), vmStat: vmStatOf(later), swap: swapOf('total = 8192.00M  used = 7410.00M  free = 782.00M'), pressure: 2, processes: processesOf(ps), diskFreeBytes: 473e9, containers: { missing: 'the Docker VM is not running' }, previous: first.state, context: {} });
  assert.equal(second.record.rates.compressedMiBps, 10);
  assert.equal(second.record.rates.swapoutMiBps, 1);
  assert.equal(second.record.rates.decompressedMiBps, null);
  assert.equal(second.record.rates.cpu.fseventsd, 0.5);
  assert.equal(second.record.rates.cpu['docker-vm'], null);
  assert.deepEqual(second.record.restarted, ['docker-vm']);
  assert.deepEqual(second.record.fell, ['decompressions']);
  assert.equal(second.record.gauges.pressure, 'warning');
  assert.deepEqual(second.record.missing, { containers: 'the Docker VM is not running' });
});

test('reads each container\'s memory and processor by its project and service, a new one with no rate, and no name of a project not the run\'s', () => {
  const list = [
    { Id: 'a1', Labels: { 'com.docker.compose.project': 'accept-1', 'com.docker.compose.service': 'typesense' } },
    { Id: 'b2', Labels: { 'com.docker.compose.project': 'accept-1', 'com.docker.compose.service': 'builder' } },
    { Id: 'c3', Labels: { 'com.docker.compose.project': 'someone-elses-project', 'com.docker.compose.service': 'db' } },
  ];
  const stats = {
    a1: { memory_stats: { usage: 300 * 1048576, limit: 512 * 1048576, stats: { inactive_file: 44 * 1048576 } }, cpu_stats: { cpu_usage: { total_usage: 10e9 }, throttling_data: { periods: 100, throttled_periods: 3, throttled_time: 1e8 } } },
    b2: null,
    c3: { memory_stats: { usage: 100 * 1048576, limit: 8 * 1073741824, stats: { inactive_file: 0 } }, cpu_stats: { cpu_usage: { total_usage: 1e9 } } },
  };
  const first = containersOf({ list, stats, own: ['accept-1'] });
  assert.deepEqual(first.record, { projects: { 'accept-1': { typesense: { memoryMiB: 256, limitMiB: 512 }, builder: null } }, others: { count: 1, memoryMiB: 100 } });
  assert.doesNotMatch(JSON.stringify(first.record), /someone-elses-project/);
  const again = containersOf({ list, stats: { ...stats, a1: { ...stats.a1, cpu_stats: { cpu_usage: { total_usage: 15e9 }, throttling_data: { periods: 150, throttled_periods: 13, throttled_time: 6e8 } } } }, previous: first.state, seconds: 10, own: ['accept-1'] });
  assert.deepEqual(again.record.projects['accept-1'].typesense, { memoryMiB: 256, limitMiB: 512, cpu: 0.5, throttledPeriods: 10, throttledSeconds: 0.5 });
});

// Lines of the log Docker Desktop keeps of its machine's start and services, `init.log`, as it
// writes them: one JSON record each, the kernel's under `kmsg`.
const record = (component, msg, time) => JSON.stringify({ component, level: 'info', msg, time });

test('keeps of what the kernel of Docker\'s machine said since a time its memory kills and crashes, and none of the rest', () => {
  const older = [
    record('kmsg', 'Memory cgroup out of memory: Killed process 101 (earlier) total-vm:1kB', '2026-12-20T09:59:59.000000000Z'),
    record('kmsg', 'typesense-serve invoked oom-killer: gfp_mask=0xcc0(GFP_KERNEL), order=0, oom_score_adj=0', '2026-12-20T10:00:01.100000000Z'),
  ].join('\n');
  const newer = [
    record('oom-tracer', 'OOM Killer: 32886 (typesense-serve) total-vm:67760kB\n', '2026-12-20T10:00:01.200000000Z'),
    record('kmsg', 'pglazyfree 0', '2026-12-20T10:00:01.300000000Z'),
    record('kmsg', '[  32900]  1000 32900      972      351       63      288         0    49152        0             0 bash', '2026-12-20T10:00:01.300000000Z'),
    record('kmsg', 'oom-kill:constraint=CONSTRAINT_MEMCG,nodemask=(null),cpuset=21e85c18717219ad,mems_allowed=0,oom_memcg=/docker/21e85c18717219ad', '2026-12-20T10:00:01.400000000Z'),
    record('kmsg', 'Memory cgroup out of memory: Killed process 32886 (typesense-serve) total-vm:67760kB, anon-rss:64184kB', '2026-12-20T10:00:01.500000000Z'),
    record('apiproxy', '>> POST /v1.56/containers/create?name=t-oom', '2026-12-20T10:00:02.000000000Z'),
    record('kmsg', 'Out of memory: Killed process 4242 (node) total-vm:3000000kB', '2026-12-20T10:00:03.000000000Z'),
    record('kmsg', 'typesense-serve[4321]: segfault at 20 ip 0000aaaa sp 0000ffff error 4 in typesense-server', '2026-12-20T10:00:04.000000000Z'),
    'not a record at all',
  ].join('\n');
  assert.deepEqual(kernelLinesOf([older, newer], { since: Date.parse('2026-12-20T10:00:00Z') }), [
    { at: '2026-12-20T10:00:01.100Z', line: 'typesense-serve invoked oom-killer: gfp_mask=0xcc0(GFP_KERNEL), order=0, oom_score_adj=0' },
    { at: '2026-12-20T10:00:01.200Z', line: 'OOM Killer: 32886 (typesense-serve) total-vm:67760kB' },
    { at: '2026-12-20T10:00:01.400Z', line: 'oom-kill:constraint=CONSTRAINT_MEMCG,nodemask=(null),cpuset=21e85c18717219ad,mems_allowed=0,oom_memcg=/docker/21e85c18717219ad' },
    { at: '2026-12-20T10:00:01.500Z', line: 'Memory cgroup out of memory: Killed process 32886 (typesense-serve) total-vm:67760kB, anon-rss:64184kB' },
    { at: '2026-12-20T10:00:03.000Z', line: 'Out of memory: Killed process 4242 (node) total-vm:3000000kB' },
    { at: '2026-12-20T10:00:04.000Z', line: 'typesense-serve[4321]: segfault at 20 ip 0000aaaa sp 0000ffff error 4 in typesense-server' },
  ]);
  assert.deepEqual(kernelLinesOf([], { since: 0 }), []);
});

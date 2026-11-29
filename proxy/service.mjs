// "handide service": runs handide at logon and starts it again whenever it exits, so a
// PC that crashed, or whose editor server stopped answering (editor.mjs: watchServeWeb),
// is back within a minute without anyone at it. One PC down then never takes the others
// down: the phone opens each PC at its own address (layer/mobile.js, layer/sw.js).
//
//   Windows: a script in the Startup folder that loops (no administrator rights, no window)
//   macOS:   a launchd agent with KeepAlive
//   Linux:   a systemd user service with Restart=always
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { HEARTBEAT_FILE, HEARTBEAT_MS } from './heartbeat.mjs';

const LABEL = 'com.handide';
const WAIT_MS = 5_000; // before starting again
const WAIT_FAST_EXIT_MS = 60_000; // after a run shorter than a minute, so a broken start does not spin
const HUNG_S = 120; // no heartbeat for this long: stuck, ended and started again
const GRACE_S = 180; // after a start (or the PC waking up) before it can count as stuck

const startupScript = () => join(process.env.APPDATA ?? join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'handide.vbs');
const launchAgent = () => join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const systemdUnit = () => join(os.homedir(), '.config', 'systemd', 'user', 'handide.service');
const run = (cmd, args) => spawnSync(cmd, args, { windowsHide: true, encoding: 'utf8' });

const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

function windowsScript({ command, folder, dataDir }) {
	// Inside a VBScript string a quote is doubled; cmd.exe then sees each argument quoted.
	const q = (s) => `""${s}""`;
	const log = join(dataDir, 'handide.log');
	const err = join(dataDir, 'handide.err.log');
	const cmd = `cmd.exe /c cd /d ${q(folder)} && echo [%date% %time%] handide start >> ${q(err)} && ${command.map(q).join(' ')} > ${q(log)} 2>> ${q(err)}`;
	// Match this server process only (not check-output / other copies).
	return watchdogScript({
		name: 'handide',
		about: 'serves VS Code to the phone',
		needle: 'handide\\proxy\\server.mjs',
		// The phone check runs this same server.mjs with its own data under check-output: on
		// 2026-11-29 that copy counted as handide running, so a stopped handide was not started.
		exclude: ['check-output'],
		cmd,
		heartbeat: join(dataDir, HEARTBEAT_FILE),
		log,
		err,
	});
}

/**
 * The Startup script's loop: starts the app when it is not running and ends it when it
 * is running but stuck: its heartbeat file (heartbeat.mjs) went stale. Kept the same as
 * handremote's (handremote/server/service.mjs).
 */
export function watchdogScript({ name, about, needle, exclude = [], cmd, heartbeat, log, err }) {
	// A VBScript string: quotes doubled. Excluded: copies of the same program that are not
	// this service (a check's own server), which must not count as it running.
	const vbs = (t) => `"${String(t).replace(/"/g, '""')}"`;
	return `' ${name} service ("${name} service install"): ${about}. Started at logon and
' again whenever it exits: after ${WAIT_MS / 1000} seconds, or after ${WAIT_FAST_EXIT_MS / 1000} if it ran for less than a
' minute. Also ended and started again when it stops answering: its heartbeat file
' (touched every ${HEARTBEAT_MS / 1000} seconds while it answers) is more than ${HUNG_S} seconds old.
' "${name} service uninstall" stops it and removes this file.
' Skips starting when ${name} is already running (no duplicate). Second copy of this script exits.
' Log: ${log} (current run)
'      ${err} (all runs, with start times and restarts for not answering)
Option Explicit
Const HUNG_S = ${HUNG_S}, GRACE_S = ${GRACE_S}
Dim sh, fso, beat, pid, startedAt, watchFrom, lastTick, everStarted, age
If WatchdogCount("${name}.vbs") > 1 Then WScript.Quit
Set sh = CreateObject("Wscript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
beat = "${heartbeat}"
startedAt = Now
watchFrom = Now
lastTick = Now
everStarted = False
Do
	' Back from sleep: the app has not had a chance to answer yet.
	If DateDiff("s", lastTick, Now) > 60 Then watchFrom = Now
	lastTick = Now
	pid = ProcId("${needle}")
	If pid = 0 Then
		If everStarted And DateDiff("s", startedAt, Now) < 60 Then WScript.Sleep ${WAIT_FAST_EXIT_MS}
		On Error Resume Next
		If fso.FileExists(beat) Then fso.DeleteFile beat, True
		On Error GoTo 0
		sh.Run "${cmd}", 0, False
		startedAt = Now
		watchFrom = Now
		everStarted = True
	ElseIf DateDiff("s", watchFrom, Now) > GRACE_S And fso.FileExists(beat) Then
		age = DateDiff("s", fso.GetFile(beat).DateLastModified, Now)
		If age > HUNG_S Then
			sh.Run "taskkill /pid " & pid & " /T /F", 0, True
			WScript.Sleep 1000 ' its cmd.exe lets go of the log
			Note "${name} did not answer for " & age & " seconds: ended it (pid " & pid & ") to start it again"
			watchFrom = Now
		End If
	End If
	WScript.Sleep ${WAIT_MS}
Loop

Sub Note(text)
	On Error Resume Next
	Dim f
	Set f = fso.OpenTextFile("${err}", 8, True)
	f.WriteLine "[" & Now & "] watchdog: " & text
	f.Close
End Sub

Function ProcId(needle)
	Dim wmi, p, cmd
	ProcId = 0
	Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")
	For Each p In wmi.ExecQuery("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='node.exe'")
		cmd = p.CommandLine
		If Not IsNull(cmd) Then
			If InStr(1, cmd, needle, 1) > 0 And Not Excluded(cmd) Then
				ProcId = p.ProcessId
				Exit Function
			End If
		End If
	Next
End Function

Function Excluded(cmd)
	Dim x
	Excluded = False
	For Each x In Array(${exclude.map(vbs).join(', ')})
		If InStr(1, cmd, x, 1) > 0 Then Excluded = True
	Next
End Function

Function WatchdogCount(needle)
	Dim wmi, p, cmd, n
	n = 0
	Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")
	For Each p In wmi.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name='wscript.exe'")
		cmd = p.CommandLine
		If Not IsNull(cmd) Then
			If InStr(1, cmd, needle, 1) > 0 Then n = n + 1
		End If
	Next
	WatchdogCount = n
End Function
`;
}

function macPlist({ command, folder, dataDir }) {
	const args = command.map((a) => `\t\t<string>${xml(a)}</string>`).join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${LABEL}</string>
	<key>ProgramArguments</key>
	<array>
${args}
	</array>
	<key>WorkingDirectory</key>
	<string>${xml(folder)}</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>${xml(process.env.PATH ?? '/usr/bin:/bin')}</string>
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>${WAIT_FAST_EXIT_MS / 1000}</integer>
	<key>StandardOutPath</key>
	<string>${xml(join(dataDir, 'handide.log'))}</string>
	<key>StandardErrorPath</key>
	<string>${xml(join(dataDir, 'handide.err.log'))}</string>
</dict>
</plist>
`;
}

function linuxUnit({ command, folder }) {
	const quote = (a) => `"${a.replace(/(["\\])/g, '\\$1')}"`;
	return `[Unit]
Description=handide: VS Code on the phone
After=network-online.target

[Service]
ExecStart=${command.map(quote).join(' ')}
WorkingDirectory=${folder}
Environment=${quote(`PATH=${process.env.PATH ?? '/usr/bin:/bin'}`)}
Restart=always
RestartSec=${WAIT_MS / 1000}

[Install]
WantedBy=default.target
`;
}

/** Ends the Startup script's loop and everything under it (handide, its editor server). */
function stopWindows() {
	const r = run('powershell.exe', [
		'-NoProfile',
		'-Command',
		"Get-CimInstance Win32_Process -Filter \"Name='wscript.exe'\" | Where-Object { $_.CommandLine -match 'handide\\.vbs' } | ForEach-Object { $_.ProcessId }",
	]);
	const pids = (r.stdout || '').split(/\s+/).filter(Boolean);
	for (const pid of pids) run('taskkill', ['/pid', pid, '/T', '/F']);
	return pids.length;
}

const uid = () => process.getuid?.() ?? 0;

async function install({ command, folder, dataDir, log }) {
	await mkdir(dataDir, { recursive: true });
	if (process.platform === 'win32') {
		if (command.some((a) => a.includes('"'))) throw new Error('a path or option with a quote (") cannot go in the Startup script');
		const file = startupScript();
		const stopped = stopWindows();
		await writeFile(file, windowsScript({ command, folder, dataDir }));
		spawn('wscript.exe', [file], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
		log(`${stopped ? 'restarted' : 'started'}; runs at logon from ${file}`);
	} else if (process.platform === 'darwin') {
		const file = launchAgent();
		await mkdir(join(os.homedir(), 'Library', 'LaunchAgents'), { recursive: true });
		run('launchctl', ['bootout', `gui/${uid()}/${LABEL}`]);
		await writeFile(file, macPlist({ command, folder, dataDir }));
		const r = run('launchctl', ['bootstrap', `gui/${uid()}`, file]);
		if (r.status !== 0) throw new Error(`launchctl bootstrap failed: ${(r.stderr || '').trim()}`);
		log(`started; runs at logon from ${file}`);
	} else {
		const file = systemdUnit();
		await mkdir(join(os.homedir(), '.config', 'systemd', 'user'), { recursive: true });
		await writeFile(file, linuxUnit({ command, folder }));
		run('systemctl', ['--user', 'daemon-reload']);
		const r = run('systemctl', ['--user', 'enable', '--now', 'handide.service']);
		if (r.status !== 0) throw new Error(`systemctl failed: ${(r.stderr || '').trim()}`);
		run('systemctl', ['--user', 'restart', 'handide.service']);
		log(`started; runs at logon from ${file}`);
		log(`to run it before anyone logs in too: loginctl enable-linger ${os.userInfo().username}`);
	}
	log(`log: ${join(dataDir, 'handide.log')}`);
}

async function uninstall({ log }) {
	if (process.platform === 'win32') {
		const stopped = stopWindows();
		await rm(startupScript(), { force: true });
		log(stopped ? 'stopped and removed' : 'removed (it was not running)');
	} else if (process.platform === 'darwin') {
		run('launchctl', ['bootout', `gui/${uid()}/${LABEL}`]);
		await rm(launchAgent(), { force: true });
		log('stopped and removed');
	} else {
		run('systemctl', ['--user', 'disable', '--now', 'handide.service']);
		await rm(systemdUnit(), { force: true });
		run('systemctl', ['--user', 'daemon-reload']);
		log('stopped and removed');
	}
}

function status({ log }) {
	if (process.platform === 'win32') {
		const file = startupScript();
		if (!existsSync(file)) return log('not installed ("handide service install" sets it up)');
		const r = run('powershell.exe', ['-NoProfile', '-Command', "@(Get-CimInstance Win32_Process -Filter \"Name='wscript.exe'\" | Where-Object { $_.CommandLine -match 'handide\\.vbs' }).Count"]);
		log(`installed (${file}); ${Number(r.stdout) > 0 ? 'running' : 'not running: log off and on, or run "handide service install" again'}`);
	} else if (process.platform === 'darwin') {
		if (!existsSync(launchAgent())) return log('not installed ("handide service install" sets it up)');
		const r = run('launchctl', ['print', `gui/${uid()}/${LABEL}`]);
		log(`installed (${launchAgent()}); ${/state = running/.test(r.stdout || '') ? 'running' : 'not running'}`);
	} else {
		if (!existsSync(systemdUnit())) return log('not installed ("handide service install" sets it up)');
		const r = run('systemctl', ['--user', 'is-active', 'handide.service']);
		log(`installed (${systemdUnit()}); ${(r.stdout || '').trim() || 'unknown'}`);
	}
}

/**
 * handide service install [folder] [options] | uninstall | status. `run` is how handide
 * itself is started: node, this server.mjs, the folder and the options as given.
 */
export async function serviceCommand(args, { run: command, folder, dataDir, log }) {
	const [action = 'status'] = args;
	if (action === 'install') return install({ command, folder, dataDir, log });
	if (action === 'uninstall') return uninstall({ log });
	if (action === 'status') return status({ log });
	throw new Error('usage: handide service install [folder] [options] | uninstall | status');
}

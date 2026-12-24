import assert from 'node:assert/strict';
import { _electron } from 'playwright';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const executablePath = process.env.APP_EXECUTABLE;
assert.ok(executablePath,'APP_EXECUTABLE required');
const temp=realpathSync.native(mkdtempSync(path.join(tmpdir(),'gitvista-native-smoke-')));
const repo=path.join(temp,'repo');mkdirSync(repo);
const raw=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
raw('init','-b','main');raw('config','user.name','GitVista smoke');raw('config','user.email','test@example.invalid');writeFileSync(path.join(repo,'file.txt'),'base\n');raw('add','.');raw('commit','-m','base');
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const app=await _electron.launch({executablePath,args:['--user-data-dir='+path.join(temp,'profile')],env,timeout:60000});
try {
  const page=await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  assert.match(await page.title(),/^GitVista/);
  if(process.env.EXPECTED_ARCH)assert.equal(await app.evaluate(()=>process.arch),process.env.EXPECTED_ARCH);
  assert.match((await page.evaluate(()=>window.gitvista.testGitPath('git'))).version,/^git version /);
  const entry=await page.evaluate(repo=>window.gitvista.openRepository(repo),repo);
  assert.ok(entry);
  assert.equal((await page.evaluate(repo=>window.gitvista.query(repo,{type:'snapshot'}),entry.path)).branch,'main');
  writeFileSync(path.join(repo,'file.txt'),'changed\n');
  assert.match((await page.evaluate(repo=>window.gitvista.query(repo,{type:'diff',path:'file.txt'}),entry.path)).text,/\+changed/);
  await page.evaluate(repo=>window.gitvista.action(repo,{type:'stage',paths:['file.txt']}),entry.path);
  await page.evaluate(repo=>window.gitvista.action(repo,{type:'commit',message:'native smoke'}),entry.path);
  assert.equal(raw('log','-1','--format=%s'),'native smoke');
  assert.deepEqual(await page.evaluate(()=>window.gitvista.sshList()),[]);
  await assert.rejects(page.evaluate(()=>window.gitvista.sshConnect({host:'-bad',directory:'/tmp/repo'})),/Invalid SSH host/);
  assert.equal((await page.evaluate(repo=>window.gitvista.query(repo,{type:'snapshot'}),entry.path)).files.length,0);
  assert.ok(await page.evaluate(()=>window.gitvista.desktopState()));
  if(process.platform==='darwin'){
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].hide());
    await app.evaluate(({app})=>app.emit('activate'));
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),true);
    assert.equal(await app.evaluate(({Menu})=>!!Menu.getApplicationMenu()),true);
  }
  console.log('PASS: packaged app launch, native Git, real local IPC snapshot/diff/stage/commit, SSH isolation, companion state.');
} finally {await app.close();rmSync(temp,{recursive:true,force:true,maxRetries:3});}

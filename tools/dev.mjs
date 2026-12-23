import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('../scratch/',import.meta.url));
mkdirSync(dir,{recursive:true});
const child=spawn(process.execPath,[fileURLToPath(new URL('../server/app.mjs',import.meta.url))],{
 cwd:dir,stdio:'inherit',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot||'',BLACKSWAN_PORT:'0'}
});
child.on('exit',code=>process.exitCode=code??0);

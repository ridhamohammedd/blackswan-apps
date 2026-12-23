// Isolated Node test process only. Advance a genuine TOTP time step per action.
import {readFileSync} from 'node:fs';
const real=Date.now;
Date.now=()=>real()+Number(readFileSync('offset-ms','utf8'));

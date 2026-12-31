import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const script=readFileSync('server/dashboard.mjs','utf8')
const read=Function('return '+script.slice(script.indexOf('async function readPhones'),script.indexOf("  const csv=$('#csv');")))()
const file=data=>new File([data],'list.csv')
assert.equal(await read(file('name,phone\n"Sam, A","07701234567"'),'B'),'phone\n07701234567')
for(const line of ['=SUM(A2),07701234567','person,"07701234567','x,@SUM(A1)','a','a,0770\0'])await assert.rejects(read(file(line),'B'))
await assert.rejects(read(new File(['invalid'],'bad.xlsx')))
await assert.rejects(read(file('07701234567'),'AA'))
console.log('PASS hosted column parser, quoted comma, formula, malformed input, unknown column and malformed XLSX')

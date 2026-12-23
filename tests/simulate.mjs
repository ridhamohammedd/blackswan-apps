// A temporary fixture for local integration tests. Never contacts Meta.
import {appendFileSync} from 'node:fs';
let sendCounter=0;
globalThis.fetch=async(url,opts)=>{
 if(String(url)==='https://lookaside.fbsbx.com/whatsapp_business/fixture')return new Response('offline-document');
 if(url.endsWith('/444444?phone_number_id=123456'))return Response.json({url:'https://lookaside.fbsbx.com/whatsapp_business/fixture',mime_type:'application/pdf',file_size:16});
 if(!url.startsWith('https://graph.facebook.com/'))throw Error('Unexpected request');
 const body=opts.body?JSON.parse(opts.body):null;
 appendFileSync('events.jsonl',JSON.stringify({url,body})+'\n');
 if(url.endsWith('/message_templates'))return Response.json({id:'12345',status:'PENDING'});
 if(url.endsWith('?fields=status'))return Response.json({status:'APPROVED'});
 if(url.endsWith('/messages'))return Response.json({messages:[{id:body.type==='text'?'message-reply':'message-'+(123+sendCounter++)}]});
 throw Error('Unexpected request');
};

import {readFile,writeFile} from 'node:fs/promises';
// rc14 misses top-level status stanzas. Acknowledge them without downloading
// unrelated status content; include offline stanzas in the existing FIFO.
// Remove this compatibility patch when the upstream handler ships.
const path='node_modules/baileys/lib/Socket/messages-recv.js';
const original=await readFile(path,'utf8');
const marker='MarkBot status acknowledgement';
if(original.includes("ws.on('CB:status'")&&!original.includes(marker)){
 console.log('Upstream status handler present; legacy MarkBot patch not required');
}else if(original.includes(marker)){
 if(!original.includes("['status', handleMarkBotStatus]")||!original.includes("ws.on('CB:status'"))throw new Error('Incomplete status patch');
 console.log('MarkBot status acknowledgement already installed');
}else{
 if(original.includes("ws.on('CB:status'"))throw new Error('Upstream status handler present; review MarkBot patch');
 let source=original;
 const replace=(from:string,to:string)=>{if(source.split(from).length!==2)throw new Error('Unexpected transport source; review status patch');source=source.replace(from,to)};
 replace('    const offlineNodeProcessor = makeOfflineNodeProcessor(new Map([',`    // ${marker}
    const handleMarkBotStatus = async (node) => {
        try {
            await sendMessageAck(node);
            logger.warn('MarkBot status stanza acknowledged');
        } catch (error) {
            onUnexpectedError(error, 'acking status stanza');
        }
    };
    const offlineNodeProcessor = makeOfflineNodeProcessor(new Map([`);
 replace("        ['notification', handleNotification]\n    ]),", "        ['notification', handleNotification],\n        ['status', handleMarkBotStatus]\n    ]),");
 replace("    ws.on('CB:ack,class:message', (node) => {",`    ws.on('CB:status', async (node) => {
        await processNode('status', node, 'acking status stanza', handleMarkBotStatus);
    });
    ws.on('CB:ack,class:message', (node) => {`);
 await writeFile(path,source);
 console.log('MarkBot status acknowledgement installed');
}

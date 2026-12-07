import {readFile,writeFile} from "node:fs/promises";
const root="node_modules/baileys";
const version=JSON.parse(await readFile(root+"/package.json","utf8")).version;
if(version!=="7.1.1")throw Error("Review recovery compatibility patch for Baileys "+version);
const receive=root+"/lib/Socket/messages-recv.js";
let src=await readFile(receive,"utf8");
const marker="MarkBot scoped phone recovery";
if(!src.includes(marker)){
 const anchor="    const requestPlaceholderResend = async (messageKey, msgData) => {";
 if(src.split(anchor).length!==2)throw Error("Unexpected recovery implementation");
 src=src.replace(anchor,anchor+`
        // ${marker}: MarkBot does not consume incoming group/channel/status content.
        // Preserve direct-chat recovery and the normal protocol retry/ack path.
        const jid = messageKey?.remoteJid || '';
        if (process.env.MARKBOT_GROUP_PHONE_RECOVERY !== 'true' &&
            (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter'))) {
            logger.warn({ scope: 'non-direct' }, 'MarkBot skipped unrelated phone recovery');
            return;
        }
        logger.warn({ scope: 'direct' }, 'MarkBot phone recovery requested');
`);
 await writeFile(receive,src);
}
const processPath=root+"/lib/Utils/process-message.js";
let body=await readFile(processPath,"utf8");
const parserMarker="MarkBot participant compatibility";
if(!body.includes(parserMarker)){
 const anchor="            const participantsIncludesMe = () => participants.find";
 const i=body.indexOf(anchor);
 if(i<0||body.indexOf(anchor,i+1)>=0)throw Error("Unexpected participant parser");
 body=body.slice(0,i)+`            // ${parserMarker}: older notifications may contain a plain JID.
            const parseParticipants = (values = []) => values.flatMap(value => {
                try {
                    const parsed = JSON.parse(value);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return [parsed];
                    if (typeof parsed === 'string') value = parsed;
                } catch {}
                if (typeof value === 'string' && /^[0-9]+(?::[0-9]+)?@(s\\.whatsapp\\.net|lid)$/.test(value)) {
                    return [{ id: value, ...(value.endsWith('@lid') ? { lid: value } : { phoneNumber: value, pn: value }) }];
                }
                logger.warn('MarkBot ignored malformed participant notification');
                return [];
            });
`+body.slice(i);
 const old="message.messageStubParameters.map((a) => JSON.parse(a)) || []";
 if(body.split(old).length!==6)throw Error("Unexpected participant parse call sites");
 body=body.replaceAll(old,"parseParticipants(message.messageStubParameters)");
 await writeFile(processPath,body);
}
console.log("MarkBot WhatsApp recovery compatibility installed.");

// Keep original screen components byte-for-byte in johnbot/src. Generate the narrow host
// adaptations from those files; never hand-redraw their DOM or CSS.
import ts from "typescript";
import {readFile,writeFile} from "node:fs/promises";
const root="apps/web/johnbot/src/";
function extract(source:string,names:string[]){
 const ast=ts.createSourceFile("source.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 return names.map(name=>{
  const node=ast.statements.find(n=>("name" in n&&n.name&&ts.isIdentifier(n.name as ts.Node)&&(n.name as ts.Identifier).text===name)||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>ts.isIdentifier(d.name)&&d.name.text===name));
  if(!node)throw Error("JohnBot source declaration missing: "+name);
  return node.getText(ast);
 }).join("\n\n");
}
function replace(s:string,from:string,to:string){if(!s.includes(from))throw Error("Upstream changed: "+from.slice(0,90));return s.replace(from,to);}
const channel=await readFile(root+"features/settings/ChannelParts.tsx","utf8");
const whatsapp=await readFile(root+"features/settings/WhatsAppIntegrationPanel.tsx","utf8");
const frame=await readFile(root+"features/window/SettingsPageFrame.tsx","utf8");
const info=await readFile(root+"features/marketplace/MarketplaceAppPage.tsx","utf8");
let link=extract(whatsapp,["LINK_ERROR","groupedCode","numberName","phoneNumber","WhatsAppLinkDialog","LinkChoice","ChoiceCard","LinkSteps","LinkWaiting"]);
// MarkBot has a built-in agent and one personal session, not a separately created orchestrator.
link=replace(link,"return whatsappOrchestrator(props.connections, props.agents) ? 2 : 1;","return 2;");
link=replace(link,'title: t("connector.whatsapp.doneTitle", { number: name() }),','title: "WhatsApp vinculado",');
link=replace(link,'description: t("connector.whatsapp.note"),','description: "Seu número está pronto para operar no MarkBot.",');
link=replace(link,'<QrCode value={qr()} size={196} label={t("connector.whatsapp.qrLabel")} />','<div className="ui-qr-code" role="img" aria-label="Código QR para vincular o WhatsApp"><img src={qr()} width={196} height={196} alt="Código QR para vincular o WhatsApp" /></div>');
link=replace(link,'const [choice, setChoice] = createSignal<WhatsAppOrchestratorChoice | null>(null);','const [choice, setChoice] = createSignal<WhatsAppOrchestratorChoice | null>(null);\n  const [consent,setConsent]=createSignal(false);');
link=replace(link,'setChoice(props.models?.initial ?? null);','setChoice(props.models?.initial ?? null);\n      setConsent(false);');
link=replace(link,'const submit = () => {','const submit = () => {\n    if(!consent())return;');
link=replace(link,'method: "qr", phone: "",','method: "qr", phone: "+55",');
link=replace(link,'draft.phone = "";','draft.phone = "+55";');
link=replace(link,'draft.phone = phone;','draft.phone = formatBrazilPhoneInput(phone);');
link=replace(link,'description={t("connector.whatsapp.phoneDescription")}','description="Brasil (+55). Digite o DDD e o número."');
link=replace(link,'error={props.invalid ? t("connector.whatsapp.phoneInvalid") : undefined}','error={props.invalid ? BRAZIL_PHONE_ERROR : undefined}');
link=replace(link,'autoComplete="tel"','autoComplete="tel" placeholder="+55 (51) 99999-9999"');
link=replace(link,'<Button type="submit" size="sm" loading={props.busy}>','<Button type="submit" size="sm" loading={props.busy} disabled={!consent()}>');
link=replace(link,'disabled={props.busy}\n            onOwnNumber=', 'disabled={props.busy}\n            consent={consent()} onConsent={setConsent}\n            onOwnNumber=');
link=replace(link,'onOwnNumber: (ownNumber: boolean) => void;','consent:boolean; onConsent:(value:boolean)=>void;\n  onOwnNumber: (ownNumber: boolean) => void;');
link=replace(link,'<ChoiceCard\n          value="dedicated"\n          label={t("connector.whatsapp.kindDedicated")}\n          description={t("connector.whatsapp.kindDedicatedDescription")}\n        />','');
link=replace(link,'      </Show>\n    </>\n  );\n}\n\nfunction ChoiceCard','      </Show>\n      <label className="whatsapp-choice-option mb-pair-consent"><Checkbox checked={props.consent} onChange={(value:any)=>props.onConsent(typeof value==="boolean"?value:value.target.checked)} /><span>Sou titular da conta e autorizo o pareamento, a gestão dos grupos selecionados e as publicações que eu aprovar. O atendimento acontece no número oficial do MarkBot.</span></label>\n    </>\n  );\n}\n\nfunction ChoiceCard');
link=replace(link,'<ChannelOrchestratorStep\n            text={WHATSAPP_TEXT}\n            avatar={WHATSAPP_ORCHESTRATOR_AVATAR}\n            models={props.models}\n            choice={choice()}\n            busy={props.busy}\n            onChoose={setChoice}\n          />','<Text>O MarkBot já está configurado.</Text>');
let channelParts=extract(channel,["channelRowKind","ChannelPage","ChannelConnectionRow","ChannelDisconnectDialog"]);
channelParts=replace(channelParts,'className="channel-page"','className="channel-page whatsapp-integration-page"');
channelParts=replace(channelParts,'            confirm\n','');
channelParts=replace(channelParts,`      danger={
        <Show when={setUp()}>
          <DangerZone
            title={t(props.text.disconnectAllTitle)}
            description={props.disconnectAllSummary}
            action={t(props.text.disconnect)}
            busy={props.busy}
            onAction={props.onDisconnectAll}
          />
        </Show>
      }
`,'');
channelParts=replace(channelParts,'          <Match when={kind() === "live"}>{action(t(props.text.pause), () => props.onSetEnabled(false))}</Match>\n','');
let panel=extract(whatsapp,["WHATSAPP_HOST_TEXT","STATE_HELP","WhatsAppIntegrationPanel"]);
// Single-account MarkBot: keep the original screen and its rows, replacing only unsupported slots.
panel=replace(panel,'const orchestrator = () => whatsappOrchestrator(props.connections, props.agents);','const orchestrator = () => null;');
panel=replace(panel,'state={whatsappIntegrationState(props.connections, props.agents, props.loadError)}','state={props.state}');
panel=replace(panel,'onDisconnectAll={props.onDisconnectAll}','onDisconnectAll={() => setDisconnecting(props.connections[0] ?? null)}');
panel=replace(panel,'onConnect={() => openDialog("number")}',`onConnect={() => openDialog("number")}
      headerAction={
        <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => openDialog("number")}>
          Adicionar número
        </Button>
      }`);
panel=replace(panel,'disconnectAllSummary={disconnectAllSummary()}','disconnectAllSummary="Encerra a sessão vinculada. Campanhas e registros comerciais são preservados."');
const numberActionsStart=panel.indexOf('            actions={');
const numberActionsEnd=panel.indexOf('          >\n            <ItemGroup',numberActionsStart);
if(numberActionsStart<0||numberActionsEnd<0)throw Error("Original number section changed");
panel=panel.slice(0,numberActionsStart)+panel.slice(numberActionsEnd);
const switchStart=panel.indexOf('                    <Show when={account(connection.workspaceId)}>');
const switchEnd=panel.indexOf('                    </Show>',switchStart);
if(switchStart<0||switchEnd<0)throw Error("Original account row changed");
panel=panel.slice(0,switchStart)+`                    <Item className="settings-modal-row"><ItemContent><ItemTitle>Número pessoal</ItemTitle><ItemDescription>O número vinculado será usado para seus grupos e publicações autorizadas. Converse com o MarkBot no canal oficial.</ItemDescription></ItemContent></Item>
`+panel.slice(switchEnd+'                    </Show>'.length);
const extraStart=panel.indexOf('          <ChannelOrchestratorSection'),extraEnd=panel.indexOf('        </>\n      }',extraStart);
if(extraStart<0||extraEnd<0)throw Error("Original channel sections changed");
panel=panel.slice(0,extraStart)+'          {props.additionalSections}\n'+panel.slice(extraEnd);
const contactsStart=panel.indexOf('      <ContactDialog'),contactsEnd=panel.indexOf('      <ChannelDisconnectDialog',contactsStart);
if(contactsStart<0||contactsEnd<0)throw Error("Original sender dialogs changed");
panel=panel.slice(0,contactsStart)+panel.slice(contactsEnd);
panel=replace(panel,'description={t("connector.whatsapp.disconnectDescription", { number: disconnectingName() })}','description="O MarkBot sai deste WhatsApp. Se necessário, remova o dispositivo em WhatsApp > Dispositivos conectados."');
panel=replace(panel,'effect={t("connector.whatsapp.disconnectEffect", { number: disconnectingName() })}','effect="O MarkBot não recebe mensagens por esta sessão até uma nova vinculação."');
panel=replace(panel,'deletesOrchestrator={props.connections.length === 1 && orchestrator() !== null}','deletesOrchestrator={false}');
const pageFrame=extract(frame,["SettingsPageFrame"]);
const information=extract(info,["AppInformation"]).replace("function AppInformation","export function AppInformation");
const imports=`// Generated from original JohnBot screen source by scripts/adapt-johnbot-screens.ts.
import React,{useEffect,useEffectEvent,useRef} from "react";
import {For,Match,Show,Switch,createSignal,createStore,createEffect,untrack,onCleanup} from "./johnbot/src/lib/solid-react-compat";
import {useText as originalText} from "./johnbot/src/components/atoms/text";
import {Button,CopyButton,Checkbox,Field,Input,Item,ItemActions,ItemContent,ItemDescription,ItemMedia,ItemGroup,SettingsSection,Link2Off,ItemTitle,Check,Trash2,TriangleAlert,Alert,AlertIcon,AlertContent,AlertTitle,AlertDescription,OctagonX,Spinner,Text,RadioGroup,ExternalLink} from "./johnbot-ui-exports";
import {IntegrationPage,DangerZone,LogoTile,WizardDialog,Stepper} from "./johnbot/src/features/settings/IntegrationLayout";
import {WhatsAppMark as WhatsAppTile} from "./johnbot/src/features/settings/brand-marks";
import {SettingsDialogShell} from "./johnbot/src/features/settings/SettingsDialogShell";
import {parseBrazilPhone as parseWhatsAppPhoneNumber,formatBrazilPhoneInput,BRAZIL_PHONE_ERROR} from "../../packages/domain/brazil-phone";
export {SettingsDialogShell};
function useText(){const value=originalText();const overrides:Record<string,string>={"connector.whatsapp.description":"Vincule seu número para administrar e publicar nos seus grupos.","connector.whatsapp.ownNumberNote":"Grupos administrados e publicações autorizadas.","connector.whatsapp.kindPersonalDescription":"O atendimento acontece no número oficial do MarkBot.","connector.whatsapp.removeEffectKept":"As campanhas e os registros comerciais permanecem no MarkBot.","markbot.paused":"Pausado","markbot.reconnecting":"Reconectando","markbot.reconnect":"Reconexão necessária","markbot.waiting":"Aguardando conexão"};return {...value,t:(key:any,params?:any)=>overrides[key]??String(value.t(key,params)).replace(/johnbot|openbot/gi,"MarkBot")};}
function messagingStateUnknown(props:any){return !!props.loadError&&!props.connections.length;}
`;
await writeFile("apps/web/johnbot-screens.tsx",(imports+extract(whatsapp,["WHATSAPP_TEXT"]).replace("const WHATSAPP_TEXT","export const WHATSAPP_TEXT")+"\n"+channelParts+"\n"+link+"\n"+panel+"\n"+pageFrame+"\n"+information+"\n").replace(/^[ \t]+$/gm,""));
console.log("Original channel page, number row, disconnect dialog, WhatsApp wizard and settings frame adapted.");

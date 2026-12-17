// Generated from original JohnBot screen source by scripts/adapt-johnbot-screens.ts.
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
export const WHATSAPP_TEXT = {
  title: "connector.whatsapp.title",
  description: "connector.whatsapp.description",
  connect: "connector.whatsapp.connect",
  attentionTitle: "connector.whatsapp.attentionTitle",
  attentionDescription: "connector.whatsapp.attentionDescription",
  disconnectAllTitle: "connector.whatsapp.disconnectAllTitle",
  disconnect: "connector.whatsapp.disconnect",
  reconnect: "connector.whatsapp.reconnect",
  pause: "connector.whatsapp.pause",
  resume: "connector.whatsapp.resume",
  rowAction: "connector.whatsapp.rowAction",
  addAgent: "connector.whatsapp.addAgent",
  orchestratorTitle: "connector.whatsapp.orchestratorTitle",
  orchestratorDescription: "connector.whatsapp.orchestratorDescription",
  orchestratorNone: "connector.whatsapp.orchestratorNone",
  orchestratorNoneDescription: "connector.whatsapp.orchestratorNoneDescription",
  note: "connector.whatsapp.note",
  connectStepBrowser: "connector.whatsapp.connectStepOpen",
  connectStepAllow: "connector.whatsapp.connectStepDevices",
  connectStepReturn: "connector.whatsapp.connectStepScan",
  connectWaiting: "connector.whatsapp.connectWaiting",
  orchestratorName: "connector.whatsapp.orchestratorName",
  orchestratorRole: "connector.whatsapp.orchestratorRole",
  orchestratorDoesReceive: "connector.whatsapp.orchestratorDoesReceive",
  orchestratorDoesDelegate: "connector.whatsapp.orchestratorDoesDelegate",
  orchestratorDoesAnswer: "connector.whatsapp.orchestratorDoesAnswer",
  orchestratorModel: "connector.whatsapp.orchestratorModel",
  removeEffectKept: "connector.whatsapp.removeEffectKept",
  removeEffectDeleted: "connector.whatsapp.removeEffectDeleted",
  keep: "connector.whatsapp.keep",
  close: "connector.whatsapp.close",
} as const satisfies ChannelText;
export function channelRowKind(connection: MessagingConnection): ChannelRowKind {
  switch (connection.state) {
    case "connected":
      return "live";
    case "paused":
      return "paused";
    case "connecting":
    case "reconnecting":
    case "rate_limited":
      return "setup";
    default:
      return "attention";
  }
}

export function ChannelPage(
  props: IntegrationPageSlots & {
    text: ChannelText;
    logo: JSX.Element;
    state: ChannelState;
    connections: readonly MessagingConnection[];
    /** True when no read of the connections worked. The page then offers no connect. */
    unknown: boolean;
    busy: boolean;
    loadError?: string | null | undefined;
    onRetry?: (() => void) | undefined;
    onConnect: () => void;
    /** A step that no section holds, in the header after the page is set up. */
    headerAction?: JSX.Element;
    disconnectAllSummary: string;
    onDisconnectAll: () => void;
    /** The sections of a page that is set up. */
    sections: JSX.Element;
    /** The dialogs. They show in every state. */
    children: JSX.Element;
  },
) {
  const { t } = useText();
  const setUp = () => props.connections.length > 0;
  return (
    <IntegrationPage
      className="channel-page whatsapp-integration-page"
      logo={props.logo}
      name={t(props.text.title)}
      status={props.state.status}
      statusLabel={t(props.state.label)}
      subtitle={t(props.text.description)}
      actions={
        <Show when={!props.unknown}>
          <Show when={!setUp()} fallback={props.headerAction}>
            <Button type="button" size="sm" disabled={props.busy} onClick={props.onConnect}>
              {t(props.text.connect)}
            </Button>
          </Show>
        </Show>
      }
      readError={props.loadError}
      onRetry={props.onRetry}
      alert={
        <Show when={props.state.attention > 0}>
          <Alert tone="warning" role="alert">
            <AlertIcon>
              <TriangleAlert />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>{t(props.text.attentionTitle, { count: props.state.attention })}</AlertTitle>
              <AlertDescription>{t(props.text.attentionDescription)}</AlertDescription>
            </AlertContent>
          </Alert>
        </Show>
      }
      tagline={props.tagline}
      intro={props.intro}
      details={props.details}
    >
      <Show when={setUp()}>{props.sections}</Show>
      {props.children}
    </IntegrationPage>
  );
}

export function ChannelConnectionRow(props: {
  text: ChannelText;
  logo: JSX.Element;
  connection: MessagingConnection;
  /** What the place does, or what to do to fix it. */
  note: string;
  busy: boolean;
  /** False when only a new connection brings the place back. */
  canReconnect?: boolean | undefined;
  onReconnect: () => void;
  onSetEnabled: (enabled: boolean) => void;
  onDisconnect: () => void;
}) {
  const { t } = useText();
  const kind = () => channelRowKind(props.connection);
  const label = (action: string) => t(props.text.rowAction, { action, name: props.connection.workspaceName });
  const action = (text: string, onClick: () => void) => (
    <Button type="button" size="sm" variant="outline" disabled={props.busy} aria-label={label(text)} onClick={onClick}>
      {text}
    </Button>
  );
  return (
    <Item className="settings-modal-row" data-status={kind()}>
      <ItemMedia>
        <LogoTile>{props.logo}</LogoTile>
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{props.connection.workspaceName}</ItemTitle>
        <ItemDescription>{props.note}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Switch>
          <Match when={kind() === "attention" && props.canReconnect !== false}>
            {action(t(props.text.reconnect), props.onReconnect)}
          </Match>
          <Match when={kind() === "paused"}>{action(t(props.text.resume), () => props.onSetEnabled(true))}</Match>
        </Switch>
        <Button
          type="button"
          size="sm"
          variant="destructive-ghost"
          disabled={props.busy}
          aria-label={label(t(props.text.disconnect))}
          onClick={props.onDisconnect}
        >
          {t(props.text.disconnect)}
        </Button>
      </ItemActions>
    </Item>
  );
}

export function ChannelDisconnectDialog(props: {
  text: ChannelText;
  logo: JSX.Element;
  /** The place; the dialog is open while it is set. */
  connection: MessagingConnection | null;
  title: string;
  description: string;
  /** What people in the place lose. */
  effect: string;
  /** No other place uses the orchestrator, so it is deleted too. */
  deletesOrchestrator: boolean;
  onConfirm: (workspaceId: string) => void;
  onClose: () => void;
}) {
  const { t } = useText();
  return (
    <WizardDialog
      open={props.connection !== null}
      closeLabel={t(props.text.close)}
      onClose={props.onClose}
      logo={props.logo}
      link="broken"
      title={props.title}
      description={props.description}
      footer={
        <>
          <Button type="button" size="sm" variant="ghost" onClick={props.onClose}>
            {t(props.text.keep)}
          </Button>
          <Show when={props.connection}>
            {(connection) => (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="integration-confirm"
                data-cuelume-tap="close"
                data-cuelume-emphasis="strong"
                onClick={() => props.onConfirm(connection().workspaceId)}
              >
                <Link2Off aria-hidden="true" />
                {t(props.text.disconnect)}
              </Button>
            )}
          </Show>
        </>
      }
    >
      <ul className="integration-effects">
        <li data-tone="danger">
          <span className="integration-effect-icon" aria-hidden="true">
            <Link2Off />
          </span>
          {props.effect}
        </li>
        <Show
          when={props.deletesOrchestrator}
          fallback={
            <li data-tone="success">
              <span className="integration-effect-icon" aria-hidden="true">
                <Check />
              </span>
              {t(props.text.removeEffectKept)}
            </li>
          }
        >
          <li data-tone="danger">
            <span className="integration-effect-icon" aria-hidden="true">
              <Trash2 />
            </span>
            {t(props.text.removeEffectDeleted)}
          </li>
        </Show>
      </ul>
    </WizardDialog>
  );
}
const LINK_ERROR = {
  timeout: "connector.whatsapp.failedTimeout",
  refused: "connector.whatsapp.failedRefused",
  busy: "connector.whatsapp.failedBusy",
  unavailable: "connector.whatsapp.failedUnavailable",
} as const satisfies Record<NonNullable<WhatsAppLinkState["error"]>, AppTextKey>;

function groupedCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function numberName(connection: MessagingConnection): string {
  return connection.workspaceName || phoneNumber(connection.workspaceId);
}

function phoneNumber(digits: string): string {
  return `+${digits}`;
}

export function WhatsAppLinkDialog(props: {
  open: boolean;
  start: DialogStart;
  connections: readonly MessagingConnection[];
  agents: readonly { id: string }[];
  busy: boolean;
  models?: WhatsAppOrchestratorModels | undefined;
  link: WhatsAppLinkState;
  /** True for a joined server: the phone links the host. */
  host?: boolean | undefined;
  onStartLink: (input: StartWhatsAppLinkInput) => void;
  onAddOrchestrator: (choice: WhatsAppOrchestratorChoice | null) => void;
  onClose: () => void;
}) {
  const { t } = useText();
  const [form, setForm] = createStore<{
    ownNumber: boolean;
    method: StartWhatsAppLinkInput["method"];
    phone: string;
    invalid: boolean;
    /** True until the user starts a link, and again after Try again. */
    choosing: boolean;
  }>({ ownNumber: true, method: "qr", phone: "+55", invalid: false, choosing: true });
  const [choice, setChoice] = createSignal<WhatsAppOrchestratorChoice | null>(null);
  const [consent,setConsent]=createSignal(false);
  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      // A link that runs already shows itself.
      const running = untrack(() => props.link.status) !== "idle";
      setForm((draft) => {
        draft.ownNumber = true;
        draft.method = "qr";
        draft.phone = "+55";
        draft.invalid = false;
        draft.choosing = !running;
      });
      setChoice(props.models?.initial ?? null);
      setConsent(false);
    },
  );
  const phase = (): LinkPhase => {
    if (form.choosing) return "choose";
    switch (props.link.status) {
      case "waiting":
        return "waiting";
      case "failed":
        return "failed";
      case "linked":
        return "linked";
      case "idle":
        // The start is on its way; a start that failed reported why, and the choice shows again.
        return props.busy ? "starting" : "choose";
    }
  };
  /** The number that the dialog is about: the new one, or the first one for the orchestrator. */
  const current = () => {
    if (props.start === "agent") return props.connections[0] ?? null;
    const workspaceId = props.link.workspaceId;
    return phase() === "linked"
      ? (props.connections.find((connection) => connection.workspaceId === workspaceId) ?? null)
      : null;
  };
  const step = (): LinkStep => {
    if (props.start === "number" && phase() !== "linked") return 0;
    return 2;
  };
  const name = () => {
    const connection = current();
    if (connection) return numberName(connection);
    const workspaceId = props.link.workspaceId;
    return workspaceId ? phoneNumber(workspaceId) : "";
  };
  const dialogLink = (): WizardLink => {
    if (step() === 2) return "connected";
    return phase() === "failed" ? "broken" : "connecting";
  };
  const copy = () => {
    switch (step()) {
      case 0:
        return {
          title: t("connector.whatsapp.connectTitle"),
          description: t(
            props.host ? "connector.whatsapp.connectDescriptionHost" : "connector.whatsapp.connectDescription",
          ),
        };
      case 1:
        return {
          title: t("connector.whatsapp.agentStepTitle"),
          description: t("connector.whatsapp.agentStepDescription", { number: name() }),
        };
      case 2:
        return {
          title: "WhatsApp vinculado",
          description: "Seu número está pronto para operar no MarkBot.",
        };
    }
  };
  const steps = () => [t("connector.whatsapp.stepNumber"), t("connector.whatsapp.stepAgent")];
  const submit = () => {
    if(!consent())return;
    const phoneNumber = form.method === "code" ? parseWhatsAppPhoneNumber(form.phone) : null;
    if (form.method === "code" && !phoneNumber) {
      setForm((draft) => {
        draft.invalid = true;
      });
      return;
    }
    setForm((draft) => {
      draft.choosing = false;
    });
    props.onStartLink({ method: form.method, phoneNumber, ownNumber: form.ownNumber });
  };
  return (
    <WizardDialog
      open={props.open}
      closeLabel={t("connector.whatsapp.close")}
      onClose={props.onClose}
      // A click outside must not stop a link that waits for the phone.
      dismissible={phase() !== "waiting"}
      logo={<WhatsAppTile />}
      link={dialogLink()}
      title={copy().title}
      description={copy().description}
      stepper={<Stepper steps={steps()} current={step()} label={t("connector.whatsapp.connect")} />}
      // Only the choice has a field and a submit; Enter elsewhere does nothing.
      onSubmit={() => {
        if (step() === 0 && phase() === "choose") submit();
      }}
      footer={
        <Switch>
          <Match when={step() === 0 && phase() === "choose"}>
            <Button type="submit" size="sm" loading={props.busy} disabled={!consent()}>
              {form.method === "qr" ? t("connector.whatsapp.showQr") : t("connector.whatsapp.getCode")}
            </Button>
          </Match>
          <Match when={step() === 0 && phase() === "failed"}>
            <Button type="button" size="sm" variant="ghost" onClick={props.onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() =>
                setForm((draft) => {
                  draft.choosing = true;
                })
              }
            >
              {t("connector.whatsapp.tryAgain")}
            </Button>
          </Match>
          <Match when={step() === 0}>
            <Button type="button" size="sm" variant="ghost" onClick={props.onClose}>
              {t("common.cancel")}
            </Button>
          </Match>
          <Match when={step() === 1}>
            <Button type="button" size="sm" loading={props.busy} onClick={() => props.onAddOrchestrator(choice())}>
              {t("connector.whatsapp.addAgent")}
            </Button>
          </Match>
          <Match when={step() === 2}>
            <Button type="button" size="sm" onClick={props.onClose}>
              {t("connector.whatsapp.done")}
            </Button>
          </Match>
        </Switch>
      }
    >
      <Switch>
        <Match when={step() === 0 && phase() === "choose"}>
          <LinkChoice
            ownNumber={form.ownNumber}
            method={form.method}
            phone={form.phone}
            invalid={form.invalid}
            disabled={props.busy}
            consent={consent()} onConsent={setConsent}
            onOwnNumber={(ownNumber) =>
              setForm((draft) => {
                draft.ownNumber = ownNumber;
              })
            }
            onMethod={(method) =>
              setForm((draft) => {
                draft.method = method;
              })
            }
            onPhone={(phone) =>
              setForm((draft) => {
                draft.phone = formatBrazilPhoneInput(phone);
                draft.invalid = false;
              })
            }
          />
        </Match>
        <Match when={step() === 0 && phase() === "failed"}>
          <Alert tone="danger" role="alert">
            <AlertIcon>
              <OctagonX />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>{t("connector.whatsapp.failedTitle")}</AlertTitle>
              <AlertDescription>{t(LINK_ERROR[props.link.error ?? "unavailable"])}</AlertDescription>
            </AlertContent>
          </Alert>
        </Match>
        <Match when={step() === 0 && phase() === "waiting" && props.link.qr}>
          {(qr) => (
            <div className="whatsapp-link-qr">
              <div className="ui-qr-code" role="img" aria-label="Código QR para vincular o WhatsApp"><img src={qr()} width={196} height={196} alt="Código QR para vincular o WhatsApp" /></div>
              <LinkSteps
                steps={[
                  "connector.whatsapp.connectStepOpen",
                  "connector.whatsapp.connectStepDevices",
                  "connector.whatsapp.connectStepScan",
                ]}
              />
              <LinkWaiting text={t("connector.whatsapp.connectWaiting")} />
            </div>
          )}
        </Match>
        <Match when={step() === 0 && phase() === "waiting" && props.link.code}>
          {(code) => (
            <>
              <div className="whatsapp-pairing-code">
                {/* Read one character at a time: the user types it on the phone from this screen alone. */}
                <output
                  className="whatsapp-pairing-digits"
                  aria-label={t("connector.whatsapp.codeLabel", { code: code().split("").join(" ") })}
                >
                  {groupedCode(code())}
                </output>
                <CopyButton
                  value={code()}
                  label={t("connector.whatsapp.copyCode")}
                  copiedLabel={t("common.copied")}
                  variant="outline"
                />
              </div>
              <LinkSteps
                steps={[
                  "connector.whatsapp.codeStepDevices",
                  "connector.whatsapp.codeStepPhone",
                  "connector.whatsapp.codeStepType",
                ]}
              />
              <LinkWaiting text={t("connector.whatsapp.codeWaiting")} />
            </>
          )}
        </Match>
        <Match when={step() === 0}>
          <LinkWaiting text={t("connector.whatsapp.starting")} />
        </Match>
        <Match when={step() === 1}>
          <Text>O MarkBot já está configurado.</Text>
        </Match>
      </Switch>
    </WizardDialog>
  );
}

function LinkChoice(props: {
  ownNumber: boolean;
  method: StartWhatsAppLinkInput["method"];
  phone: string;
  invalid: boolean;
  disabled: boolean;
  consent:boolean; onConsent:(value:boolean)=>void;
  onOwnNumber: (ownNumber: boolean) => void;
  onMethod: (method: StartWhatsAppLinkInput["method"]) => void;
  onPhone: (phone: string) => void;
}) {
  const { t } = useText();
  return (
    <>
      <RadioGroup.Root
        className="whatsapp-choice"
        aria-label={t("connector.whatsapp.kindLabel")}
        value={props.ownNumber ? "own" : "dedicated"}
        disabled={props.disabled}
        onChange={(value) => props.onOwnNumber(value === "own")}
      >
        <ChoiceCard
          value="own"
          label={t("connector.whatsapp.kindPersonal")}
          description={t("connector.whatsapp.kindPersonalDescription")}
        />

      </RadioGroup.Root>
      <RadioGroup.Root
        className="whatsapp-choice"
        data-layout="row"
        aria-label={t("connector.whatsapp.methodLabel")}
        value={props.method}
        disabled={props.disabled}
        onChange={(value) => props.onMethod(value === "code" ? "code" : "qr")}
      >
        <ChoiceCard value="qr" label={t("connector.whatsapp.methodQr")} />
        <ChoiceCard value="code" label={t("connector.whatsapp.methodCode")} />
      </RadioGroup.Root>
      <Show when={props.method === "code"}>
        <Field
          label={t("connector.whatsapp.phoneLabel")}
          description="Brasil (+55). Digite o DDD e o número."
          error={props.invalid ? BRAZIL_PHONE_ERROR : undefined}
          required
        >
          <Input
            type="tel"
            autoComplete="tel" placeholder="+55 (51) 99999-9999"
            value={props.phone}
            disabled={props.disabled}
            onValueChange={props.onPhone}
          />
        </Field>
      </Show>
      <label className="whatsapp-choice-option mb-pair-consent"><Checkbox checked={props.consent} onChange={(value:any)=>props.onConsent(typeof value==="boolean"?value:value.target.checked)} /><span>Sou titular da conta e autorizo o pareamento, a gestão dos grupos selecionados e as publicações que eu aprovar. O atendimento acontece no número oficial do MarkBot.</span></label>
    </>
  );
}

function ChoiceCard(props: { value: string; label: string; description?: string }) {
  return (
    <RadioGroup.Item className="whatsapp-choice-option" value={props.value}>
      <RadioGroup.ItemInput />
      <RadioGroup.ItemControl className="whatsapp-choice-card">
        <span className="whatsapp-choice-dot" aria-hidden="true" />
        <span className="whatsapp-choice-text">
          <RadioGroup.ItemLabel className="whatsapp-choice-name">{props.label}</RadioGroup.ItemLabel>
          <Show when={props.description}>
            {(description) => (
              <RadioGroup.ItemDescription className="whatsapp-choice-hint">{description()}</RadioGroup.ItemDescription>
            )}
          </Show>
        </span>
      </RadioGroup.ItemControl>
    </RadioGroup.Item>
  );
}

function LinkSteps(props: { steps: readonly AppTextKey[] }) {
  const { t } = useText();
  return (
    <ol className="channel-checklist whatsapp-link-steps">
      <For each={props.steps}>
        {(step, index) => (
          <li>
            <span className="whatsapp-link-step-index" aria-hidden="true">
              {index() + 1}
            </span>
            {t(step)}
          </li>
        )}
      </For>
    </ol>
  );
}

function LinkWaiting(props: { text: JSX.Element }) {
  return (
    <div className="channel-waiting" aria-live="polite">
      <Spinner size="sm" />
      <Text variant="caption" tone="muted">
        {props.text}
      </Text>
    </div>
  );
}
const WHATSAPP_HOST_TEXT = {
  ...WHATSAPP_TEXT,
  description: "connector.whatsapp.descriptionHost",
} as const satisfies ChannelText;

const STATE_HELP: Partial<Record<MessagingConnection["state"], AppTextKey>> = {
  // WhatsApp removed the linked device: only a new link brings the number back.
  invalid_token: "connector.whatsapp.helpLoggedOut",
  secret_storage_unavailable: "connector.whatsapp.helpError",
  error: "connector.whatsapp.helpError",
};

export function WhatsAppIntegrationPanel(props: WhatsAppIntegrationPanelProps) {
  const { t, format } = useText();
  const [dialogOpen, setDialogOpen] = createSignal(false);
  /** Kept after the dialog closes, so its last step stays while it closes. */
  const [dialogStart, setDialogStart] = createSignal<DialogStart>("number");
  const [disconnecting, setDisconnecting] = createSignal<MessagingConnection | null>(null);
  /** The number that the contact or group dialog adds to; each dialog is open while it is set. */
  const [addingContact, setAddingContact] = createSignal<string | null>(null);
  const [addingGroup, setAddingGroup] = createSignal<string | null>(null);
  const orchestrator = () => null;
  const account = (workspaceId: string) => props.accounts.find((entry) => entry.workspaceId === workspaceId);
  /** The numbers whose settings are known, in the order of the number list. */
  const linked = () =>
    props.connections.flatMap((connection) => {
      const settings = account(connection.workspaceId);
      return settings ? [{ connection, account: settings }] : [];
    });
  const disconnectAllSummary = () =>
    t(
      orchestrator() === null
        ? "connector.whatsapp.disconnectAllSummary"
        : "connector.whatsapp.disconnectAllSummaryOrchestrator",
    );
  const note = (connection: MessagingConnection) => {
    if (connection.retryAt)
      return t("connector.whatsapp.retryAt", {
        time: format.date(new Date(connection.retryAt), { hour: "numeric", minute: "2-digit" }),
      });
    const help =
      connection.state === "invalid_token" && props.hostName
        ? "connector.whatsapp.helpLoggedOutHost"
        : STATE_HELP[connection.state];
    if (help) return t(help);
    return account(connection.workspaceId)?.ownNumber === false
      ? t("connector.whatsapp.dedicatedNote")
      : t("connector.whatsapp.ownNumberNote");
  };
  const rowLabel = (action: string, name: string) => t("connector.whatsapp.rowAction", { action, name });
  const disconnectingName = () => {
    const connection = disconnecting();
    return connection ? numberName(connection) : "";
  };
  const openDialog = (start: DialogStart) => {
    setDialogStart(start);
    setDialogOpen(true);
  };
  const closeDialog = () => {
    setDialogOpen(false);
    if (dialogStart() === "number") props.onEndLink();
  };
  // A page that goes away with the dialog open ends its link too: nothing reads it after.
  onCleanup(() => {
    if (dialogOpen() && dialogStart() === "number") props.onEndLink();
  });

  return (
    <ChannelPage
      text={props.hostName ? WHATSAPP_HOST_TEXT : WHATSAPP_TEXT}
      logo={<WhatsAppTile />}
      state={props.state}
      connections={props.connections}
      unknown={messagingStateUnknown(props)}
      busy={props.busy}
      loadError={props.loadError}
      onRetry={props.onRetry}
      onConnect={() => openDialog("number")}
      headerAction={
        <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => openDialog("number")}>
          Adicionar número
        </Button>
      }
      disconnectAllSummary="Encerra a sessão vinculada. Campanhas e registros comerciais são preservados."
      onDisconnectAll={() => setDisconnecting(props.connections[0] ?? null)}
      tagline={props.tagline}
      intro={props.intro}
      details={props.details}
      sections={
        <>
          <SettingsSection
            title={t("connector.whatsapp.numbersTitle")}
          >
            <ItemGroup className="settings-modal-card">
              <For each={props.connections}>
                {(connection) => (
                  <>
                    <ChannelConnectionRow
                      text={WHATSAPP_TEXT}
                      logo={<WhatsAppTile />}
                      connection={connection}
                      note={note(connection)}
                      busy={props.busy}
                      // WhatsApp removed the device. Only a new link from the phone brings the number back.
                      canReconnect={connection.state !== "invalid_token"}
                      action={
                        <Show when={connection.state === "invalid_token"}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={props.busy}
                            aria-label={rowLabel(t("connector.whatsapp.linkAgain"), numberName(connection))}
                            onClick={() => openDialog("number")}
                          >
                            {t("connector.whatsapp.linkAgain")}
                          </Button>
                        </Show>
                      }
                      onReconnect={() => props.onReconnect(connection.workspaceId)}
                      onSetEnabled={(enabled) => props.onSetEnabled(connection.workspaceId, enabled)}
                      onDisconnect={() => setDisconnecting(connection)}
                    />
                    <Item className="settings-modal-row"><ItemContent><ItemTitle>Número pessoal</ItemTitle><ItemDescription>O número vinculado será usado para seus grupos e publicações autorizadas. Converse com o MarkBot no canal oficial.</ItemDescription></ItemContent></Item>

                  </>
                )}
              </For>
            </ItemGroup>
          </SettingsSection>

          {props.additionalSections}
        </>
      }
    >
      <WhatsAppLinkDialog
        open={dialogOpen()}
        start={dialogStart()}
        connections={props.connections}
        agents={props.agents}
        busy={props.busy}
        models={props.models}
        link={props.link}
        host={props.hostName !== undefined}
        onStartLink={props.onStartLink}
        onAddOrchestrator={props.onAddOrchestrator}
        onClose={closeDialog}
      />
      <ChannelDisconnectDialog
        text={WHATSAPP_TEXT}
        logo={<WhatsAppTile />}
        connection={disconnecting()}
        title={t("connector.whatsapp.disconnectTitle", { number: disconnectingName() })}
        description="O MarkBot sai deste WhatsApp. Se necessário, remova o dispositivo em WhatsApp > Dispositivos conectados."
        effect="O MarkBot não recebe mensagens por esta sessão até uma nova vinculação."
        // The last linked number: its disconnect deletes the WhatsApp Orchestrator.
        deletesOrchestrator={false}
        onConfirm={(workspaceId) => {
          setDisconnecting(null);
          props.onDisconnectNumber(workspaceId);
        }}
        onClose={() => setDisconnecting(null)}
      />
    </ChannelPage>
  );
}
export function SettingsPageFrame(props: {
  heading: JSX.Element;
  /** Content between the heading and the section list, such as a search. */
  children?: JSX.Element;
  sectionsHidden?: boolean;
  onMounts: (mounts: SettingsPagePlacement | undefined) => void;
  /** Escape outside a popup or a text field of the window. */
  onEscape: () => void;
}) {
  const navRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const onMounts = useEffectEvent(props.onMounts);
  const onEscape = useEffectEvent(props.onEscape);

  useEffect(() => {
    const nav = navRef.current;
    const content = contentRef.current;
    const root = rootRef.current;
    if (!root || !nav || !content) return;
    onMounts({ nav, content });
    // As on the usage and schedule pages, the heading takes the focus, so a screen reader reads the
    // page that opened. The settings shell puts the focus back on the opener when the page closes.
    root.querySelector<HTMLElement>(".settings-page-title")?.focus({ preventScroll: true });
    // Escape closes the page, as it closed the settings dialog. On the document and after the
    // delegated handlers, so a control that handles Escape keeps it. A click can put the focus back on
    // the rail or the server menu, so a target outside the page also counts, except an open popup or a
    // text field.
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]")) return;
      if (target && !root.contains(target) && target.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      onEscape();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      onMounts(undefined);
    };
  }, []);

  return (
    <div className="settings-page" ref={rootRef}>
      <div className="settings-page-nav">
        {props.heading}
        {props.children}
        <div className="settings-page-sections" ref={navRef} hidden={props.sectionsHidden} />
      </div>
      <div className="settings-page-content" ref={contentRef} />
    </div>
  );
}
export function AppInformation(props: {
  description?: string | undefined;
  developer: string;
  category: string;
  version?: string | undefined;
  links: readonly AppInformationLink[];
  onOpenUrl: (url: string) => void;
}) {
  const { t } = useText();
  return (
    <SettingsSection title={t("plugin.section.information")}>
      <ItemGroup className="settings-modal-card">
        <div className="integration-card-body">
          <Show when={props.description}>
            {(description) => (
              <Text as="p" variant="body-sm">
                {description()}
              </Text>
            )}
          </Show>
          {/* `dt` and `dd` stay direct children of the list: axe rejects a wrapper per row. */}
          <dl className="marketplace-props marketplace-info">
            <dt>
              <Text as="span" variant="caption" tone="muted">
                {t("plugin.info.developer")}
              </Text>
            </dt>
            <dd>
              <Text as="span" variant="body-sm">
                {props.developer}
              </Text>
            </dd>
            <dt>
              <Text as="span" variant="caption" tone="muted">
                {t("plugin.info.category")}
              </Text>
            </dt>
            <dd>
              <Text as="span" variant="body-sm">
                {props.category}
              </Text>
            </dd>
            <Show when={props.version}>
              {(version) => (
                <>
                  <dt>
                    <Text as="span" variant="caption" tone="muted">
                      {t("plugin.info.version")}
                    </Text>
                  </dt>
                  <dd>
                    <Text as="span" variant="body-sm">
                      {version()}
                    </Text>
                  </dd>
                </>
              )}
            </Show>
            <For each={props.links}>
              {(link) => (
                <>
                  <dt>
                    <Text as="span" variant="caption" tone="muted">
                      {link.label}
                    </Text>
                  </dt>
                  <dd>
                    <Button
                      type="button"
                      variant="link"
                      className="marketplace-link"
                      aria-label={`${link.label}: ${link.text}`}
                      onClick={() => props.onOpenUrl(link.url)}
                    >
                      {link.text}
                      <ExternalLink aria-hidden="true" />
                    </Button>
                  </dd>
                </>
              )}
            </For>
          </dl>
        </div>
      </ItemGroup>
    </SettingsSection>
  );
}

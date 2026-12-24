// Where each service's link or token comes from. These steps happen in the customer's own account.
export function GoogleChatHelp() {
  return (
    <details className="text-sm text-muted-foreground">
      <summary className="cursor-pointer">How do I get this?</summary>
      <ol className="list-decimal pl-5 pt-2 space-y-1">
        <li>On a computer, open chat.google.com and go to the space. Only managers should be in it.</li>
        <li>Click the arrow next to the space's name, then Apps &amp; integrations.</li>
        <li>Click Add webhooks, name it TillVerify and save.</li>
        <li>Click the three dots next to it, then Copy link, and paste it here.</li>
      </ol>
      <p className="pt-2">
        This needs a Google Workspace business account. If Add webhooks is missing, your Workspace administrator has to
        allow incoming webhooks.
      </p>
    </details>
  );
}

export default function ConnectHelp({ service }: { service: "teams" | "slack" }) {
  return (
    <details className="text-sm text-muted-foreground">
      <summary className="cursor-pointer">How do I get this?</summary>
      {service === "slack" ? (
        <ol className="list-decimal pl-5 pt-2 space-y-1">
          <li>Go to api.slack.com/apps, choose Create New App, then From scratch. Name it TillVerify (messages show that name) and pick your workspace.</li>
          <li>Under OAuth &amp; Permissions, add the Bot Token Scopes chat:write, users:read and users:read.email.</li>
          <li>Press Install to Workspace and approve it.</li>
          <li>Copy the Bot User OAuth Token (starts with xoxb-) and paste it here.</li>
        </ol>
      ) : (
        <ol className="list-decimal pl-5 pt-2 space-y-1">
          <li>In Teams, open the Workflows app and create a flow from blank.</li>
          <li>Trigger: <b>When a Teams webhook request is received</b>. Set who can trigger it to <b>Anyone</b>.</li>
          <li>Add the action <b>Post card in a chat or channel</b>. Post as: Flow bot. Post in: Chat with Flow bot.</li>
          <li>Recipient (as an expression): <code>triggerBody()?['recipient']</code></li>
          <li>Adaptive Card (as an expression): <code>triggerBody()?['card']</code></li>
          <li>Save, copy the link from the trigger and paste it here. Add a second owner to the flow.</li>
        </ol>
      )}
    </details>
  );
}

// A one-page "how to count at close" sheet to print for staff, built with text only so a
// company name can't inject anything. The wording matches the buttons on the counting screen.
export function printStaffHandout(companyName: string, link: string): boolean {
  const sheet = window.open("", "_blank");
  if (!sheet) return false;
  const doc = sheet.document;
  const add = (parent: HTMLElement, tag: string, text = "", style = "") => {
    const el = doc.createElement(tag);
    el.textContent = text;
    el.setAttribute("style", style);
    parent.appendChild(el);
    return el;
  };
  const steps = (title: string, lines: string[]) => {
    add(doc.body, "h2", title, "font-size:17px;margin:18px 0 6px");
    const list = add(doc.body, "ol", "", "margin:0;padding-left:22px;line-height:1.55");
    for (const line of lines) add(list, "li", line);
  };

  doc.title = `${companyName} - counting at close`;
  doc.body.setAttribute("style", "font-family:Arial,sans-serif;font-size:14px;max-width:640px;margin:24px auto;padding:0 16px");
  add(doc.body, "h1", `${companyName}: counting the drawer at close`, "font-size:22px;margin:0 0 8px");
  add(doc.body, "p", `Go to: ${link}`, "font-size:16px;font-weight:bold;margin:0 0 12px");
  add(doc.body, "p", "Your Employee ID: ______________     Temporary PIN: ______________", "margin:0");

  steps("The first time", [
    "Sign in with your Employee ID and the temporary PIN.",
    "Choose your own PIN. Don't share it: it is your signature on every count.",
    "To put it on a phone: iPhone, open the link in Safari, tap Share, then Add to Home Screen. Android, open it in Chrome, tap the three dots, then Install app or Add to Home screen.",
  ]);
  steps("Every close", [
    "Sign in. If you work at more than one store, pick the store you are counting.",
    "Enter Cash Sales, Check Sales and any Cash Out, then tap Continue to Cash Count.",
    "Count the drawer and enter how many of each bill and coin.",
    "Enter each check with its date, number, name and amount. Enter vendor checks in their own section.",
    "Tap Review & Submit, look over the totals, then tap Submit. It can't be changed afterwards.",
    "Put the deposit in the bag.",
  ]);
  add(doc.body, "p", "Finish the count before closing the page or app. Anything not submitted is lost.", "margin-top:18px;font-weight:bold");
  sheet.focus();
  sheet.print();
  return true;
}

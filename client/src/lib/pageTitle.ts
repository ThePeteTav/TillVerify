// The browser tab: a company's name on its pages, TillVerify everywhere else.
// The icon is always TillVerify's cash drawer (see index.html).
export function setPageTitle(companyName?: string) {
  document.title = companyName ? `${companyName} - TillVerify` : "TillVerify";
}

/** Convert route references in engine messages to the labels on the desks. */
export function deskCopy(text: string): string {
  return text.replaceAll("/finances", "Contracts").replaceAll("/trades", "Trades").replaceAll("/roster", "Roster");
}

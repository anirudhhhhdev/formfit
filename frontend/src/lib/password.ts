/** bcrypt (the server's password hash) only accepts up to 72 bytes; an emoji counts as 4. */
export function passwordProblem(password: string): string | null {
  return new TextEncoder().encode(password).length > 72
    ? "Password is too long: at most 72 bytes (72 plain letters or digits; emoji and accented letters count more)."
    : null;
}

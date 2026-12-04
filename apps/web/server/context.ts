/** The narrow view of the signed-in user that procedures and pages use. */
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** The account's photo, when the sign-in provider gives one. */
  image?: string | null;
};

export type Session = { user: SessionUser };

/**
 * Initial context every caller supplies: the route handlers and the
 * server-side client pass the real Neon Auth reader (`getServerSession`),
 * tests pass a fake. The middleware that turns it into a workspace is the
 * same in both cases.
 */
export type InitialContext = {
  getSession: (options?: { fresh?: boolean }) => Promise<Session | null>;
};

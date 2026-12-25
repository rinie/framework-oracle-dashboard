// Used by both the pages and the backend. Everyone who can open a page can read
// this file, so the token is not a secret: the servers only run named queries.
// Put a login in front of the servers if the results are private.
export const servers = {
  past: {address: "quack:localhost:9494", token: "anonymous"},
  live: {address: "quack:localhost:9495", token: "anonymous"}
};

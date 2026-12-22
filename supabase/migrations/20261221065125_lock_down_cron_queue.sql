-- Only the database scheduler needs the network request queue. It carries a private worker token while requests wait.
revoke all on schema net from public, anon, authenticated;
revoke all on all tables in schema net from public, anon, authenticated;
revoke execute on all functions in schema net from public, anon, authenticated;

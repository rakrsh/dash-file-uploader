Operations
==========

Daily operations
----------------

Run ``cleanup_expired_uploads(app)`` periodically. Monitor staging disk usage,
SQLite database size, rejected request counts, cleanup removals, and
authorization failures.

Reverse proxies must permit at least a 64 MiB request body and align idle
timeouts with the transfer and finalization lifecycle. Keep the storage root,
database, and application workers on the documented shared topology.

Incidents
---------

Storage exhaustion
   Stop accepting new sessions, inspect free disk capacity, run bounded cleanup,
   and verify no unrelated staging or completed files are removed.

Unauthorized upload
   Disable the authorizer or route at the host application, preserve session
   identifiers and timestamps, and review authorization logs without exposing
   file contents.

Interrupted finalization
   Keep staging data until cleanup/expiry; a session that is not marked
   ``completed`` must never be surfaced as a completed callback reference.

Corrupt or partial upload
   Reject finalization on size mismatch or integrity failure. Re-run cleanup
   only for the session's own staging directory.

Security reporting
------------------

Use GitHub private vulnerability reporting. Do not include credentials or real
uploaded files in public issues or support tickets.

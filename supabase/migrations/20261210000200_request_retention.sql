-- Idempotency keys older than 30 days can no longer be retried by a client.
select cron.schedule('zemin-purge-requests', '17 3 * * *', $$select pilot.purge_requests()$$);

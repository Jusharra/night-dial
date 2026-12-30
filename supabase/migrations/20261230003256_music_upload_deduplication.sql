-- Only new upload reservations participate. Existing versions and library links keep their IDs.
create unique index music_upload_one_reservation_per_checksum on public.artist_assets (sha256)
 where source_path like 'audio-uploads/%';

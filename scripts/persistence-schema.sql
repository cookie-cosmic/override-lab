-- Backend-only recovery snapshots. No browser role can read authentication or workspace data.
CREATE TABLE IF NOT EXISTS public.override_lab_snapshots (
  revision bigint PRIMARY KEY,
  payload text NOT NULL,
  checksum text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.override_lab_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.override_lab_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.override_lab_snapshots TO service_role;
CREATE OR REPLACE FUNCTION public.override_lab_save_snapshot(expected_revision bigint, snapshot_payload text, snapshot_checksum text)
RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE latest bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(715092617);
  SELECT COALESCE(MAX(revision), 0) INTO latest FROM public.override_lab_snapshots;
  IF latest <> expected_revision THEN
    RAISE EXCEPTION 'snapshot revision conflict';
  END IF;
  INSERT INTO public.override_lab_snapshots(revision, payload, checksum)
    VALUES(latest + 1, snapshot_payload, snapshot_checksum);
  DELETE FROM public.override_lab_snapshots WHERE revision <= latest - 9;
  RETURN latest + 1;
END;
$$;
REVOKE ALL ON FUNCTION public.override_lab_save_snapshot(bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.override_lab_save_snapshot(bigint, text, text) TO service_role;

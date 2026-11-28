CREATE TABLE IF NOT EXISTS soac_m02.document_events (
    id uuid PRIMARY KEY,
    ficha_folio text NOT NULL REFERENCES soac_m02.fichas(folio),
    document_type text NOT NULL,
    status text NOT NULL CHECK (status IN ('SOLICITADO','RECIBIDO','EN REVISIÓN')),
    drive_file_id text,
    actor_uid text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (status='SOLICITADO' OR drive_file_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS document_events_folio_id ON soac_m02.document_events (ficha_folio,id DESC);

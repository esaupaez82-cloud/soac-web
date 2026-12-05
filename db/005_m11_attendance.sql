CREATE TABLE soac_m02.hr_attendance_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    employee_uid text NOT NULL CHECK (length(employee_uid) BETWEEN 1 AND 128),
    event_type text NOT NULL CHECK (event_type IN ('entrada', 'salida')),
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hr_attendance_employee_history
    ON soac_m02.hr_attendance_events (employee_uid, id DESC);

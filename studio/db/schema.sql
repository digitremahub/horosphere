-- Base dédiée au studio (ne pas partager celle d'Horosphère).
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  plan text NOT NULL DEFAULT 'gratuit' CHECK (plan IN ('gratuit', 'studio', 'pro')),
  stripe_customer_id text UNIQUE,
  stripe_subscription_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_codes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL,
  ip text NOT NULL,
  code_hash text NOT NULL,
  essais int NOT NULL DEFAULT 0,
  utilise boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_codes_email_idx ON login_codes (email, created_at);
CREATE INDEX IF NOT EXISTS login_codes_ip_idx ON login_codes (ip, created_at);

-- Une ligne = un clip IA décompté. Un clip en échec n'est pas décompté.
CREATE TABLE IF NOT EXISTS clips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  plan text NOT NULL,
  prompt text NOT NULL,
  statut text NOT NULL DEFAULT 'en_cours' CHECK (statut IN ('en_cours', 'pret', 'echec')),
  status_url text,
  response_url text,
  video_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clips_user_idx ON clips (user_id, created_at);
CREATE INDEX IF NOT EXISTS clips_plan_idx ON clips (plan, created_at);

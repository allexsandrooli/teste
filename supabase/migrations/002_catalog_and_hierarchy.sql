
-- =========================================================
-- MEMORIA DE APROVACAO V2
-- Migration 002: Catalogo compartilhado e hierarquia
-- Preserva as tabelas e os dados da migration 001.
-- =========================================================

-- 1. CATALOGO DE CONCURSOS
CREATE TABLE IF NOT EXISTS public.contests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  institution text,
  state text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. EDICOES DOS EDITAIS
CREATE TABLE IF NOT EXISTS public.contest_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id uuid NOT NULL
    REFERENCES public.contests(id) ON DELETE CASCADE,
  label text NOT NULL,
  year integer,
  source_title text,
  source_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contest_id, label)
);

-- 3. MATERIAS DO CATALOGO
CREATE TABLE IF NOT EXISTS public.catalog_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL
    REFERENCES public.contest_editions(id) ON DELETE CASCADE,
  name text NOT NULL,
  icon text DEFAULT '📘',
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, name),
  UNIQUE (id, edition_id)
);

-- 4. ASSUNTOS DO CATALOGO
CREATE TABLE IF NOT EXISTS public.catalog_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  catalog_subject_id uuid NOT NULL,
  parent_topic_id uuid,
  name text NOT NULL,
  code text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT catalog_topics_subject_fk
    FOREIGN KEY (catalog_subject_id)
    REFERENCES public.catalog_subjects(id)
    ON DELETE CASCADE,

  CONSTRAINT catalog_topics_parent_fk
    FOREIGN KEY (parent_topic_id, catalog_subject_id)
    REFERENCES public.catalog_topics(id, catalog_subject_id)
    ON DELETE CASCADE,

  CONSTRAINT catalog_topics_not_own_parent
    CHECK (parent_topic_id IS NULL OR parent_topic_id <> id),

  UNIQUE (id, catalog_subject_id)
);

-- 5. EDITAIS ADOTADOS PELO USUARIO
CREATE TABLE IF NOT EXISTS public.user_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  edition_id uuid NOT NULL
    REFERENCES public.contest_editions(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, edition_id),
  UNIQUE (id, user_id)
);

-- 6. VINCULOS DO CATALOGO COM A ESTRUTURA PESSOAL

ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS catalog_subject_id uuid
  REFERENCES public.catalog_subjects(id) ON DELETE SET NULL;

ALTER TABLE public.topics
  ADD COLUMN IF NOT EXISTS catalog_topic_id uuid
  REFERENCES public.catalog_topics(id) ON DELETE SET NULL;

ALTER TABLE public.topics
  ADD COLUMN IF NOT EXISTS parent_topic_id uuid;

-- 7. INDICES E CHAVES PARA INTEGRIDADE ENTRE USUARIOS

CREATE UNIQUE INDEX IF NOT EXISTS subjects_id_user_uidx
  ON public.subjects(id, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS topics_id_subject_user_uidx
  ON public.topics(id, subject_id, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS cards_id_user_uidx
  ON public.cards(id, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS questions_id_user_uidx
  ON public.questions(id, user_id);

-- Uma materia pessoal nao deve duplicar o mesmo item do catalogo.
CREATE UNIQUE INDEX IF NOT EXISTS subjects_user_catalog_uidx
  ON public.subjects(user_id, catalog_subject_id)
  WHERE catalog_subject_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS topics_user_catalog_uidx
  ON public.topics(user_id, catalog_topic_id)
  WHERE catalog_topic_id IS NOT NULL;

-- 8. CHAVES COMPOSTAS: MATERIA E USUARIO

ALTER TABLE public.topics
  ADD CONSTRAINT topics_subject_user_fk
  FOREIGN KEY (subject_id, user_id)
  REFERENCES public.subjects(id, user_id)
  ON DELETE CASCADE;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_subject_user_fk
  FOREIGN KEY (subject_id, user_id)
  REFERENCES public.subjects(id, user_id)
  ON DELETE SET NULL (subject_id);

-- 9. HIERARQUIA DOS ASSUNTOS PESSOAIS

ALTER TABLE public.topics
  ADD CONSTRAINT topics_parent_same_subject_fk
  FOREIGN KEY (parent_topic_id, subject_id, user_id)
  REFERENCES public.topics(id, subject_id, user_id)
  ON DELETE CASCADE;

-- 10. QUESTOES: GARANTIR QUE O ASSUNTO PERTENCE
-- A MESMA MATERIA E AO MESMO USUARIO.

ALTER TABLE public.questions
  ADD CONSTRAINT questions_topic_subject_user_fk
  FOREIGN KEY (topic_id, subject_id, user_id)
  REFERENCES public.topics(id, subject_id, user_id)
  ON DELETE SET NULL (topic_id);

-- 11. FLASHCARDS: MATERIA, ASSUNTO E USUARIO

ALTER TABLE public.cards
  ADD CONSTRAINT cards_subject_user_fk
  FOREIGN KEY (subject_id, user_id)
  REFERENCES public.subjects(id, user_id)
  ON DELETE CASCADE;

ALTER TABLE public.cards
  ADD CONSTRAINT cards_topic_subject_user_fk
  FOREIGN KEY (topic_id, subject_id, user_id)
  REFERENCES public.topics(id, subject_id, user_id)
  ON DELETE CASCADE;

-- 12. HISTORICO: GARANTIR QUE O FLASHCARD
-- PERTENCE AO MESMO USUARIO DA REVISAO.

ALTER TABLE public.review_logs
  ADD CONSTRAINT review_logs_card_user_fk
  FOREIGN KEY (card_id, user_id)
  REFERENCES public.cards(id, user_id)
  ON DELETE CASCADE;

-- 13. INDICES COMPLEMENTARES

CREATE INDEX IF NOT EXISTS topics_subject_idx
  ON public.topics(subject_id);

CREATE INDEX IF NOT EXISTS topics_parent_idx
  ON public.topics(parent_topic_id);

CREATE INDEX IF NOT EXISTS questions_subject_idx
  ON public.questions(subject_id);

CREATE INDEX IF NOT EXISTS questions_topic_idx
  ON public.questions(topic_id);

CREATE INDEX IF NOT EXISTS cards_subject_idx
  ON public.cards(subject_id);

CREATE INDEX IF NOT EXISTS cards_topic_idx
  ON public.cards(topic_id);

CREATE INDEX IF NOT EXISTS cards_source_question_idx
  ON public.cards(source_question_id);

CREATE INDEX IF NOT EXISTS review_logs_card_date_idx
  ON public.review_logs(card_id, reviewed_at DESC);

CREATE INDEX IF NOT EXISTS catalog_topics_subject_position_idx
  ON public.catalog_topics(catalog_subject_id, position);

CREATE INDEX IF NOT EXISTS user_editions_user_idx
  ON public.user_editions(user_id);

-- 14. RLS DO CATALOGO

ALTER TABLE public.contests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contest_editions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_editions ENABLE ROW LEVEL SECURITY;

-- Concursos publicados podem ser consultados por todos.
CREATE POLICY "published contests readable"
ON public.contests
FOR SELECT
TO anon, authenticated
USING (is_published = true);

-- Edicoes publicadas de concursos publicados.
CREATE POLICY "published editions readable"
ON public.contest_editions
FOR SELECT
TO anon, authenticated
USING (
  is_published = true
  AND EXISTS (
    SELECT 1
    FROM public.contests c
    WHERE c.id = contest_id
      AND c.is_published = true
  )
);

-- Materias de edicoes publicadas.
CREATE POLICY "published catalog subjects readable"
ON public.catalog_subjects
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.contest_editions e
    JOIN public.contests c ON c.id = e.contest_id
    WHERE e.id = edition_id
      AND e.is_published = true
      AND c.is_published = true
  )
);

-- Assuntos de materias publicadas.
CREATE POLICY "published catalog topics readable"
ON public.catalog_topics
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.catalog_subjects s
    JOIN public.contest_editions e ON e.id = s.edition_id
    JOIN public.contests c ON c.id = e.contest_id
    WHERE s.id = catalog_subject_id
      AND e.is_published = true
      AND c.is_published = true
  )
);

-- Cada usuario acessa somente suas inscricoes.
CREATE POLICY "users own editions"
ON public.user_editions
FOR ALL
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- 15. PERMISSOES

GRANT SELECT ON
  public.contests,
  public.contest_editions,
  public.catalog_subjects,
  public.catalog_topics
TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.user_editions
TO authenticated;

-- Nenhuma permissao de escrita no catalogo compartilhado
-- e concedida aos usuarios comuns.


BEGIN;

-- 1. Uma questao nao pode ter assunto sem materia.
ALTER TABLE public.questions
ADD CONSTRAINT questions_topic_requires_subject
CHECK (
  topic_id IS NULL OR subject_id IS NOT NULL
);

-- 2. A questao de origem de um flashcard deve pertencer
-- ao mesmo usuario do flashcard.
ALTER TABLE public.cards
ADD CONSTRAINT cards_source_question_user_fk
FOREIGN KEY (source_question_id, user_id)
REFERENCES public.questions(id, user_id)
ON DELETE SET NULL (source_question_id);

-- 3. Substituir a politica de inscricoes por politicas
-- especificas para cada operacao.
DROP POLICY IF EXISTS "users own editions"
ON public.user_editions;

-- Consultar somente as proprias inscricoes.
CREATE POLICY "users read own editions"
ON public.user_editions
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Inscrever-se somente em editais publicados.
CREATE POLICY "users enroll published editions"
ON public.user_editions
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND EXISTS (
    SELECT 1
    FROM public.contest_editions e
    JOIN public.contests c ON c.id = e.contest_id
    WHERE e.id = edition_id
      AND e.is_published = true
      AND c.is_published = true
  )
);

-- Atualizar somente as proprias inscricoes.
CREATE POLICY "users update own editions"
ON public.user_editions
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (
  auth.uid() = user_id
  AND EXISTS (
    SELECT 1
    FROM public.contest_editions e
    JOIN public.contests c ON c.id = e.contest_id
    WHERE e.id = edition_id
      AND e.is_published = true
      AND c.is_published = true
  )
);

-- Cancelar somente as proprias inscricoes.
CREATE POLICY "users delete own editions"
ON public.user_editions
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);

COMMIT;

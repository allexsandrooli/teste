
BEGIN;

-- =====================================================
-- 1. VALIDAR USUÁRIO E EDIÇÃO
-- =====================================================

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM auth.users
        WHERE id = '855a5993-366c-4beb-b8d3-d52081e13bc2'
    ) THEN
        RAISE EXCEPTION 'Usuário não encontrado.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.contest_editions e
        JOIN public.contests c ON c.id = e.contest_id
        WHERE c.slug = 'pmpb'
          AND e.label = 'Edital verticalizado 2023'
    ) THEN
        RAISE EXCEPTION 'Edição PMPB 2023 não encontrada.';
    END IF;
END $$;

CREATE TEMP TABLE _target_edition ON COMMIT DROP AS
SELECT e.id
FROM public.contest_editions e
JOIN public.contests c ON c.id = e.contest_id
WHERE c.slug = 'pmpb'
  AND e.label = 'Edital verticalizado 2023';

-- =====================================================
-- 2. CRIAR INSCRIÇÃO
-- =====================================================

INSERT INTO public.user_editions (
    user_id,
    edition_id,
    is_active
)
SELECT
    '855a5993-366c-4beb-b8d3-d52081e13bc2',
    id,
    true
FROM _target_edition
WHERE NOT EXISTS (
    SELECT 1
    FROM public.user_editions ue
    WHERE ue.user_id = '855a5993-366c-4beb-b8d3-d52081e13bc2'
      AND ue.edition_id = _target_edition.id
);

-- =====================================================
-- 3. IMPORTAR DISCIPLINAS
-- =====================================================

INSERT INTO public.subjects (
    user_id,
    name,
    icon,
    catalog_subject_id
)
SELECT
    '855a5993-366c-4beb-b8d3-d52081e13bc2',
    cs.name,
    cs.icon,
    cs.id
FROM public.catalog_subjects cs
JOIN _target_edition e ON e.id = cs.edition_id
ON CONFLICT (user_id, catalog_subject_id)
WHERE catalog_subject_id IS NOT NULL
DO NOTHING;

-- =====================================================
-- 4. IMPORTAR TODOS OS TÓPICOS
-- =====================================================

INSERT INTO public.topics (
    user_id,
    subject_id,
    name,
    catalog_topic_id
)
SELECT
    '855a5993-366c-4beb-b8d3-d52081e13bc2',
    s.id,
    ct.name,
    ct.id
FROM public.catalog_topics ct
JOIN public.catalog_subjects cs
    ON cs.id = ct.catalog_subject_id
JOIN _target_edition e
    ON e.id = cs.edition_id
JOIN public.subjects s
    ON s.catalog_subject_id = cs.id
   AND s.user_id = '855a5993-366c-4beb-b8d3-d52081e13bc2'
ON CONFLICT (user_id, catalog_topic_id)
WHERE catalog_topic_id IS NOT NULL
DO NOTHING;

-- =====================================================
-- 5. RESTAURAR HIERARQUIA
-- =====================================================

UPDATE public.topics child
SET parent_topic_id = parent.id
FROM public.catalog_topics child_catalog
JOIN public.catalog_topics parent_catalog
    ON parent_catalog.id = child_catalog.parent_topic_id
JOIN public.catalog_subjects cs
    ON cs.id = child_catalog.catalog_subject_id
JOIN _target_edition e
    ON e.id = cs.edition_id
JOIN public.topics parent
    ON parent.catalog_topic_id = parent_catalog.id
   AND parent.user_id = '855a5993-366c-4beb-b8d3-d52081e13bc2'
WHERE child.catalog_topic_id = child_catalog.id
  AND child.user_id = '855a5993-366c-4beb-b8d3-d52081e13bc2';

COMMIT;

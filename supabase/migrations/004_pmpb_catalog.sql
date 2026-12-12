
BEGIN;

-- =========================================================
-- 1. CONCURSO E EDIÇÃO
-- =========================================================

INSERT INTO public.contests (
    slug, name, institution, state, is_published
)
VALUES (
    'pmpb',
    'PMPB - Polícia Militar da Paraíba',
    'Polícia Militar da Paraíba',
    'PB',
    false
)
ON CONFLICT (slug) DO UPDATE SET
    name = EXCLUDED.name,
    institution = EXCLUDED.institution,
    state = EXCLUDED.state
;

CREATE TEMP TABLE _pmpb_contest ON COMMIT DROP AS
SELECT id
FROM public.contests
WHERE slug = 'pmpb';

INSERT INTO public.contest_editions (
    contest_id,
    label,
    year,
    source_title,
    is_published
)
SELECT
    id,
    'Edital verticalizado 2023',
    2023,
    'EDITAL VERTICALIZADO PMPB OFICIAL.pdf - Estude com Método / Allan Martins',
    false
FROM _pmpb_contest
ON CONFLICT (contest_id, label) DO UPDATE SET
    year = EXCLUDED.year,
    source_title = EXCLUDED.source_title;

CREATE TEMP TABLE _pmpb_edition ON COMMIT DROP AS
SELECT e.id
FROM public.contest_editions e
JOIN _pmpb_contest c ON c.id = e.contest_id
WHERE e.label = 'Edital verticalizado 2023';

-- =========================================================
-- 2. DISCIPLINAS
-- =========================================================

INSERT INTO public.catalog_subjects (
    edition_id, name, icon, position
)
SELECT
    e.id,
    s.name,
    s.icon,
    s.position
FROM _pmpb_edition e
CROSS JOIN (
    VALUES
    ('Língua Portuguesa', '📘', 1),
    ('Raciocínio Lógico', '🧠', 2),
    ('Geografia', '🌎', 3),
    ('História da Paraíba', '📜', 4),
    ('Noções de Informática', '💻', 5),
    ('Direito Constitucional', '⚖️', 6),
    ('Noções de Direito Penal', '⚖️', 7),
    ('Noções de Direito Processual Penal', '📚', 8),
    ('Noções de Direito Militar', '🛡️', 9),
    ('Legislação Extravagante', '📖', 10),
    ('Noções de Sociologia', '👥', 11)
) AS s(name, icon, position)
ON CONFLICT (edition_id, name) DO UPDATE SET
    icon = EXCLUDED.icon,
    position = EXCLUDED.position;

CREATE TEMP TABLE _pmpb_subjects ON COMMIT DROP AS
SELECT id, name
FROM public.catalog_subjects
WHERE edition_id = (SELECT id FROM _pmpb_edition);

-- =========================================================
-- 3. GARANTIR IDENTIFICAÇÃO ÚNICA DOS TÓPICOS
-- =========================================================

CREATE UNIQUE INDEX IF NOT EXISTS
    catalog_topics_subject_code_unique
ON public.catalog_topics (catalog_subject_id, code)
WHERE code IS NOT NULL;

-- =========================================================
-- 4. TÓPICOS E SUBTÓPICOS
-- =========================================================

CREATE TEMP TABLE _pmpb_topic_seed (
    subject_name text NOT NULL,
    code text NOT NULL,
    parent_code text,
    topic_name text NOT NULL,
    position integer NOT NULL
) ON COMMIT DROP;

INSERT INTO _pmpb_topic_seed
(subject_name, code, parent_code, topic_name, position)
VALUES

-- LÍNGUA PORTUGUESA (16)

('Língua Portuguesa','1',NULL,'Compreensão e intelecção de textos.',1),
('Língua Portuguesa','2',NULL,'Tipologia textual.',2),
('Língua Portuguesa','3',NULL,'Coesão e coerência.',3),
('Língua Portuguesa','4',NULL,'Figuras de linguagem.',4),
('Língua Portuguesa','5',NULL,'Ortografia.',5),
('Língua Portuguesa','6',NULL,'Acentuação gráfica.',6),
('Língua Portuguesa','7',NULL,'Emprego do sinal indicativo de crase.',7),
('Língua Portuguesa','8',NULL,'Formação, classe e emprego de palavras.',8),
('Língua Portuguesa','9',NULL,'Sintaxe da oração e do período.',9),
('Língua Portuguesa','10',NULL,'Pontuação.',10),
('Língua Portuguesa','11',NULL,'Concordância nominal e verbal.',11),
('Língua Portuguesa','12',NULL,'Colocação pronominal.',12),
('Língua Portuguesa','13',NULL,'Regência nominal e verbal.',13),
('Língua Portuguesa','14',NULL,'Equivalência e transformação de estruturas.',14),
('Língua Portuguesa','15',NULL,'Paralelismo sintático.',15),
('Língua Portuguesa','16',NULL,'Relações de sinonímia e antonímia.',16),

-- RACIOCÍNIO LÓGICO (8)

('Raciocínio Lógico','1',NULL,'Lógica proporcional.',1),
('Raciocínio Lógico','2',NULL,'Argumentação lógica.',2),
('Raciocínio Lógico','3',NULL,'Raciocínio sequencial.',3),
('Raciocínio Lógico','4',NULL,'Raciocínio lógico quantitativo.',4),
('Raciocínio Lógico','5',NULL,'Raciocínio lógico analítico.',5),
('Raciocínio Lógico','6',NULL,'Diagramas lógicos.',6),
('Raciocínio Lógico','7',NULL,'Análise combinatória.',7),
('Raciocínio Lógico','8',NULL,'Probabilidade.',8),

-- GEOGRAFIA (4)

('Geografia','1',NULL,'Geografia da Paraíba',1),
('Geografia','1.1','1','Formação do território paraibano.',2),
('Geografia','1.2','1','Geografia física: relevo, clima, vegetação, hidrografia.',3),
('Geografia','1.3','1','Geografia humana: aspectos econômicos, sociais e culturais.',4),

-- HISTÓRIA DA PARAÍBA (20)
-- A numeração 2.1 a 2.20 foi preservada.
-- O documento não apresenta um tópico-pai explícito.

('História da Paraíba','2.1',NULL,'Origens e conquista da Paraíba (1574-1585).',1),
('História da Paraíba','2.2',NULL,'A presença de portugueses, franceses e espanhóis no território paraibano.',2),
('História da Paraíba','2.3',NULL,'Povos indígenas do litoral ao sertão.',3),
('História da Paraíba','2.4',NULL,'A Paraíba no sistema de capitanias hereditárias e a conquista do interior.',4),
('História da Paraíba','2.5',NULL,'Holandeses na Paraíba. Inquisição e expulsão de jesuítas.',5),
('História da Paraíba','2.6',NULL,'A Paraíba no século XIX. Independência.',6),
('História da Paraíba','2.7',NULL,'Primeiro Reinado.',7),
('História da Paraíba','2.8',NULL,'Período Regencial.',8),
('História da Paraíba','2.9',NULL,'Segundo Reinado.',9),
('História da Paraíba','2.10',NULL,'A Confederação do Equador.',10),
('História da Paraíba','2.11',NULL,'A Paraíba e a Guerra do Paraguai.',11),
('História da Paraíba','2.12',NULL,'A Paraíba e o Quebra-quilos.',12),
('História da Paraíba','2.13',NULL,'O Ronco das Abelhas.',13),
('História da Paraíba','2.14',NULL,'A Paraíba na República.',14),
('História da Paraíba','2.15',NULL,'A Paraíba no século XX.',15),
('História da Paraíba','2.16',NULL,'Oligarquias, coronelismo e cangaço.',16),
('História da Paraíba','2.17',NULL,'Revolta de Princesa.',17),
('História da Paraíba','2.18',NULL,'Revolução de 30.',18),
('História da Paraíba','2.19',NULL,'Revolução Constitucionalista de 1932.',19),
('História da Paraíba','2.20',NULL,'Intentona Comunista 1935. A Paraíba no Estado Novo de Vargas. A Paraíba e a Segunda Guerra Mundial.',20),

-- NOÇÕES DE INFORMÁTICA (18)

('Noções de Informática','1',NULL,'Conceito de Internet e Intranet.',1),

('Noções de Informática','2',NULL,'Ferramentas e aplicativos de navegação, de correio eletrônico, de grupo de discussão, de busca e pesquisa.',2),
('Noções de Informática','2.1','2','Ferramentas e aplicativos de navegação.',3),
('Noções de Informática','2.2','2','Correio eletrônico.',4),
('Noções de Informática','2.3','2','Grupo de discussão.',5),
('Noções de Informática','2.4','2','Busca e pesquisa.',6),

('Noções de Informática','3',NULL,'Principais aplicativos para edição de textos, planilhas eletrônicas, geração de material escrito, audiovisual e outros.',7),
('Noções de Informática','3.1','3','Edição de textos.',8),
('Noções de Informática','3.2','3','Planilhas eletrônicas.',9),
('Noções de Informática','3.3','3','Geração de material escrito.',10),
('Noções de Informática','3.4','3','Audiovisual.',11),
('Noções de Informática','3.5','3','Outros.',12),

('Noções de Informática','4',NULL,'Pacote Microsoft Office.',13),
('Noções de Informática','4.1','4','Noções de sistema operacional (Windows e Linux).',14),
('Noções de Informática','4.2','4','Conceitos de proteção e segurança.',15),
('Noções de Informática','4.3','4','Noções de vírus, worms, phishing e pragas virtuais.',16),
('Noções de Informática','4.4','4','Aplicativos para segurança (antivírus, firewall, anti-spyware e VPN).',17),
('Noções de Informática','4.5','4','Computação na nuvem (cloud computing).',18),

-- DIREITO CONSTITUCIONAL (19)

('Direito Constitucional','1',NULL,'Dos Direitos e Garantias Fundamentais em Espécie.',1),
('Direito Constitucional','1.2','1','Direito à vida.',2),
('Direito Constitucional','1.3','1','Direito à Liberdade.',3),
('Direito Constitucional','1.4','1','Princípio da Igualdade (Art. 5° I).',4),
('Direito Constitucional','1.5','1','Princípio da legalidade e da Anterioridade Penal (Art. 5° II, XXXIX).',5),
('Direito Constitucional','1.6','1','Liberdade da Manifestação do Pensamento (Art. 5° IV).',6),
('Direito Constitucional','1.7','1','Inviolabilidade da Intimidade. Vida Privada, Honra e Imagem (Art. 5° X).',7),
('Direito Constitucional','1.8','1','Inviolabilidade do Lar (Art. 5° XI).',8),
('Direito Constitucional','1.9','1','Sigilo de Correspondência e de Comunicação (Art. 5° XII).',9),
('Direito Constitucional','1.10','1','Liberdade de Locomoção (Art. 5° XV).',10),
('Direito Constitucional','1.11','1','Direito de Reunião e de Associação (Art. 5° XVI, XVII, XVIII, XIX, XX e XXI).',11),
('Direito Constitucional','1.12','1','Direito de Propriedade (Art. 5° XXII e XXIII).',12),
('Direito Constitucional','1.13','1','Vedação ao Racismo (Art. 5° XLII).',13),
('Direito Constitucional','1.14','1','Garantia às Integridades Física e Moral do Preso (Art. 5° XLIX).',14),
('Direito Constitucional','1.15','1','Vedação às Provas Ilícitas (Art. 5° LVI).',15),
('Direito Constitucional','1.16','1','Princípio da Presunção de Inocência (Art. 5° LVII).',16),
('Direito Constitucional','1.17','1','Privilégio Contra a Auto-Incriminação (Art. 5° LXIII).',17),
('Direito Constitucional','2',NULL,'Dos militares dos Estados, do Distrito Federal e dos Territórios (art. 42).',18),
('Direito Constitucional','3',NULL,'Da Segurança Pública (art. 144).',19),

-- NOÇÕES DE DIREITO PENAL (13)

('Noções de Direito Penal','1',NULL,'Princípios constitucionais do Direito Penal.',1),
('Noções de Direito Penal','2',NULL,'A lei penal no tempo.',2),
('Noções de Direito Penal','3',NULL,'A lei penal no espaço.',3),
('Noções de Direito Penal','4',NULL,'Interpretação da lei penal.',4),
('Noções de Direito Penal','5',NULL,'Infração penal: espécies.',5),
('Noções de Direito Penal','6',NULL,'Sujeito ativo e sujeito passivo da infração penal.',6),
('Noções de Direito Penal','7',NULL,'Tipicidade, ilicitude, culpabilidade, punibilidade.',7),
('Noções de Direito Penal','8',NULL,'Excludentes de ilicitude e de culpabilidade.',8),
('Noções de Direito Penal','9',NULL,'Imputabilidade penal.',9),
('Noções de Direito Penal','10',NULL,'Concurso de pessoas.',10),
('Noções de Direito Penal','11',NULL,'Crimes contra a pessoa (homicídio, das lesões corporais, da rixa).',11),
('Noções de Direito Penal','12',NULL,'Crimes contra o patrimônio (furto, roubo, extorsão, extorsão mediante sequestro).',12),
('Noções de Direito Penal','13',NULL,'Crimes contra a administração pública (peculato e suas formas, concussão, corrupção ativa e passiva, prevaricação).',13),

-- NOÇÕES DE DIREITO PROCESSUAL PENAL (3)

('Noções de Direito Processual Penal','1',NULL,'Inquérito Policial.',1),
('Noções de Direito Processual Penal','2',NULL,'Da ação penal: Espécies.',2),
('Noções de Direito Processual Penal','3',NULL,'Da prisão, das medidas cautelares e da liberdade provisória.',3),

-- NOÇÕES DE DIREITO MILITAR (15)

('Noções de Direito Militar','1',NULL,'Estatuto dos Policiais Militares da Paraíba (Lei 3.909/77).',1),
('Noções de Direito Militar','1.1','1','Da Hierarquia e da Disciplina (Art. 12 à 19).',2),
('Noções de Direito Militar','1.2','1','Do Valor Policial Militar (Art. 26).',3),
('Noções de Direito Militar','1.3','1','Da Ética Policial Militar (Art. 27 à 29).',4),
('Noções de Direito Militar','1.4','1','Dos Deveres Policiais Militares (Art. 30).',5),
('Noções de Direito Militar','1.5','1','Do Compromisso Policial Militar (Art. 31).',6),
('Noções de Direito Militar','1.6','1','Do Comando e da Subordinação (Art. 33 à 39).',7),
('Noções de Direito Militar','2',NULL,'Lei Complementar Estadual nº 87/2008.',8),
('Noções de Direito Militar','3',NULL,'Crime militar: caracterização do crime militar (art. 9º do CPM); propriamente e impropriamente militar.',9),
('Noções de Direito Militar','4',NULL,'Violência contra superior (art. 157 CPM).',10),
('Noções de Direito Militar','5',NULL,'Violência contra inferior (art. 175 CPM).',11),
('Noções de Direito Militar','6',NULL,'Abandono de Posto (art. 195 CPM).',12),
('Noções de Direito Militar','7',NULL,'Embriaguez em serviço (art. 202 CPM).',13),
('Noções de Direito Militar','8',NULL,'Dormir em serviço (art. 203 CPM).',14),
('Noções de Direito Militar','9',NULL,'Justiça Militar Estadual. Art. 125, §§ 3º, 4º e 5º CF/88; Art. 187 a 198 da Lei Complementar 096/10 (Lei de Organização e Divisão Judiciárias do Estado da Paraíba).',15),

-- LEGISLAÇÃO EXTRAVAGANTE (11)

('Legislação Extravagante','1',NULL,'Lei nº 13.869/2019 (Abuso de Autoridade).',1),
('Legislação Extravagante','2',NULL,'Lei nº 8.072/90 (Crimes Hediondos).',2),
('Legislação Extravagante','3',NULL,'Lei nº 9.455/97 (Tortura).',3),
('Legislação Extravagante','4',NULL,'Lei nº 8.069/90 (Estatuto da Criança e do Adolescente).',4),
('Legislação Extravagante','4.1','4','Das disposições Preliminares (Art. 1º à 6º).',5),
('Legislação Extravagante','4.2','4','Das medidas de proteção (Art. 98 à 102).',6),
('Legislação Extravagante','4.3','4','Da prática de Ato Infracional (Art. 103 à 128).',7),
('Legislação Extravagante','4.4','4','Das medidas Pertinentes aos Pais ou responsável (Art. 129 e 130).',8),
('Legislação Extravagante','5',NULL,'Lei 11.340/2006 lei Maria da Penha.',9),
('Legislação Extravagante','5.1','5','Das medidas protetivas de urgência e do crime de descumprimento de medidas protetivas de urgência.',10),
('Legislação Extravagante','6',NULL,'Lei nº 10.826/2003 (Estatuto do Desarmamento).',11),

-- NOÇÕES DE SOCIOLOGIA (4)

('Noções de Sociologia','1',NULL,'Reivindicações populares urbanas. Movimentos sociais e lutas pela moradia.',1),
('Noções de Sociologia','2',NULL,'Movimentos sociais e educação.',2),
('Noções de Sociologia','3',NULL,'Movimentos e lutas sociais na história do Brasil.',3),
('Noções de Sociologia','4',NULL,'Classes Sociais e movimentos sociais.',4);

-- =========================================================
-- 5. INSERIR TÓPICOS-PAI
-- =========================================================

INSERT INTO public.catalog_topics (
    catalog_subject_id,
    parent_topic_id,
    name,
    code,
    position
)
SELECT
    s.id,
    NULL,
    t.topic_name,
    t.code,
    t.position
FROM _pmpb_topic_seed t
JOIN _pmpb_subjects s ON s.name = t.subject_name
WHERE t.parent_code IS NULL
ON CONFLICT (catalog_subject_id, code)
WHERE code IS NOT NULL
DO UPDATE SET
    name = EXCLUDED.name,
    parent_topic_id = NULL,
    position = EXCLUDED.position;

-- =========================================================
-- 6. INSERIR SUBTÓPICOS
-- =========================================================

INSERT INTO public.catalog_topics (
    catalog_subject_id,
    parent_topic_id,
    name,
    code,
    position
)
SELECT
    s.id,
    parent.id,
    child.topic_name,
    child.code,
    child.position
FROM _pmpb_topic_seed child
JOIN _pmpb_subjects s
    ON s.name = child.subject_name
JOIN public.catalog_topics parent
    ON parent.catalog_subject_id = s.id
   AND parent.code = child.parent_code
WHERE child.parent_code IS NOT NULL
ON CONFLICT (catalog_subject_id, code)
WHERE code IS NOT NULL
DO UPDATE SET
    name = EXCLUDED.name,
    parent_topic_id = EXCLUDED.parent_topic_id,
    position = EXCLUDED.position;

COMMIT;

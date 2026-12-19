// Perfis de stack (Sprint 23, passo 3): comandos de teste, lint, build e cobertura por ecossistema, em tabela
// declarativa. A detecção só olha marcadores de arquivo; nenhum comando é executado aqui (o gate de verificação
// reexecuta os comandos do perfil fixado na ficha do projeto).

export interface ComandosDaStack {
  readonly test?: string;
  readonly lint?: string;
  readonly build?: string;
  readonly coverage?: string;
}

export interface PerfilDeStack {
  readonly id: string;
  readonly language: string;
  /** Arquivos que denunciam a stack, relativos à pasta do componente. */
  readonly markers: readonly string[];
  readonly commands: ComandosDaStack;
}

export const PERFIS_DE_STACK: readonly PerfilDeStack[] = [
  {
    id: 'node',
    language: 'JavaScript/TypeScript',
    markers: ['package.json'],
    commands: { test: 'npm test', lint: 'npm run lint', build: 'npm run build' },
  },
  {
    id: 'python',
    language: 'Python',
    markers: ['pyproject.toml', 'requirements.txt', 'setup.py'],
    commands: {
      test: 'python -m pytest',
      lint: 'ruff check .',
      build: 'python -m build',
      coverage: 'python -m pytest --cov',
    },
  },
  {
    id: 'java-maven',
    language: 'Java',
    markers: ['pom.xml'],
    commands: { test: 'mvn test', build: 'mvn package' },
  },
  {
    id: 'java-gradle',
    language: 'Java/Kotlin',
    markers: ['build.gradle', 'build.gradle.kts'],
    commands: { test: './gradlew test', build: './gradlew build' },
  },
  {
    id: 'go',
    language: 'Go',
    markers: ['go.mod'],
    commands: {
      test: 'go test ./...',
      lint: 'go vet ./...',
      build: 'go build ./...',
      coverage: 'go test -cover ./...',
    },
  },
  {
    id: 'rust',
    language: 'Rust',
    markers: ['Cargo.toml'],
    commands: { test: 'cargo test', lint: 'cargo clippy', build: 'cargo build' },
  },
  {
    id: 'dotnet',
    language: 'C#/.NET',
    markers: ['global.json', 'Directory.Build.props'],
    commands: { test: 'dotnet test', build: 'dotnet build' },
  },
];

/** Pastas candidatas além da raiz (a porta de arquivos não lista a raiz sem entrar em `node_modules`). */
export const PASTAS_CANDIDATAS = ['backend', 'frontend', 'api', 'web', 'server', 'client', 'app', 'service'] as const;

export interface StackDetectada {
  readonly id: string;
  readonly language: string;
  /** Pasta do componente (`.` para a raiz). */
  readonly root: string;
  /** Arquivo que provou a stack: a fonte da afirmação. */
  readonly source: string;
  readonly commands: ComandosDaStack;
}

/** Scripts do package.json que viram comandos do perfil Node (só o que existe de fato). */
export function comandosDoNode(packageJson: string): ComandosDaStack {
  let scripts: Record<string, unknown> = {};
  try {
    const lido: unknown = JSON.parse(packageJson);
    if (typeof lido === 'object' && lido !== null && 'scripts' in lido) {
      const s = (lido as { scripts: unknown }).scripts;
      if (typeof s === 'object' && s !== null) scripts = s as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  const tem = (n: string) => typeof scripts[n] === 'string';
  const cobertura = ['test:coverage', 'coverage'].find(tem);
  return {
    ...(tem('test') ? { test: 'npm test' } : {}),
    ...(tem('lint') ? { lint: 'npm run lint' } : {}),
    ...(tem('build') ? { build: 'npm run build' } : {}),
    ...(cobertura ? { coverage: `npm run ${cobertura}` } : {}),
  };
}

/** Detecta as stacks pelas pastas candidatas; `lerSeExiste` vem da porta de arquivos (uma leitura por marcador). */
export async function detectarStacks(
  lerSeExiste: (caminho: string) => Promise<string | undefined>,
  pastasExtras: readonly string[] = [],
): Promise<StackDetectada[]> {
  const achadas: StackDetectada[] = [];
  for (const root of ['.', ...PASTAS_CANDIDATAS, ...pastasExtras]) {
    for (const perfil of PERFIS_DE_STACK) {
      for (const marcador of perfil.markers) {
        const caminho = root === '.' ? marcador : `${root}/${marcador}`;
        const conteudo = await lerSeExiste(caminho);
        if (conteudo === undefined) continue;
        const commands = perfil.id === 'node' ? comandosDoNode(conteudo) : perfil.commands;
        achadas.push({ id: perfil.id, language: perfil.language, root, source: caminho, commands });
        break;
      }
    }
  }
  return achadas;
}

import { describe, expect, it } from 'vitest';
import { cortarEmChunks } from '../../../src/core/conhecimento/chunks.js';
import { simbolosDoTrecho } from '../../../src/core/conhecimento/simbolos.js';

const s = (arq: string, texto: string) => simbolosDoTrecho(arq, texto.split('\n'));

describe('símbolos de código em várias linguagens', () => {
  it('extrai declarações de TypeScript, Python, Go, Java, Rust e Ruby', () => {
    expect(s('a.ts', 'export async function buscar() {}\nexport class Foo {}\nconst x = 1;')).toEqual([
      'buscar',
      'Foo',
      'x',
    ]);
    expect(s('a.py', 'class A:\n    def metodo(self):\n        pass\nasync def b(): pass')).toEqual([
      'A',
      'metodo',
      'b',
    ]);
    expect(s('a.go', 'func (r *R) Salvar() {}\ntype Repo struct {}\nfunc Main() {}')).toEqual([
      'Salvar',
      'Repo',
      'Main',
    ]);
    expect(s('A.java', 'public final class Servico {\n}\ninterface Porta {}')).toEqual(['Servico', 'Porta']);
    expect(s('a.rs', 'pub fn abre() {}\nstruct S;\nimpl S {}')).toEqual(['abre', 'S']);
    expect(s('a.rb', 'module M\n  def self.x\n  end\nend')).toEqual(['M', 'x']);
  });

  it('linguagem desconhecida não gera símbolo e o limite vale', () => {
    expect(s('a.txt', 'def x')).toEqual([]);
    const muitos = Array.from({ length: 20 }, (_, i) => `def f${i}(): pass`).join('\n');
    expect(s('a.py', muitos)).toHaveLength(8);
  });

  it('os símbolos entram no contexto do chunk de código (viram títulos do mapa)', () => {
    const [c] = cortarEmChunks('projeto:code', 'pkg/a.go', 'func Main() {}\n', 'code');
    expect(c?.contexto).toBe('pkg/a.go > Main');
    const [m] = cortarEmChunks('projeto:docs', 'a.md', '# T\ntexto', 'markdown');
    expect(m?.contexto).toContain('T');
  });
});

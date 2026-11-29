import { describe, expect, it } from 'vitest';
import { projectMatches, projectName, projectsOf, toolLabel } from './project';
import { trace } from './testing';

describe('projectMatches', () => {
  it('compares the last folder of a cwd with the last part of a project name', () => {
    expect(projectMatches('C:\\Projectss\\AgentDesk', 'Hirukadeven07/AgentDesk')).toBe(true);
    expect(projectMatches('/home/a/shop', 'acme/shop-api')).toBe(false);
    expect(projectMatches('/home/a/Shop/', 'shop')).toBe(true);
    expect(projectMatches('', 'shop')).toBe(false);
  });
});

describe('projectName', () => {
  it('is the last folder of a path on any system', () => {
    expect(projectName('C:\\Projectss\\AgentDesk')).toBe('AgentDesk');
    expect(projectName('/home/a/shop/')).toBe('shop');
    expect(projectName('shop-web')).toBe('shop-web');
  });

  it('lists each project once, sorted', () => {
    const ts = [trace([], { id: 'a', project: '/x/b' }), trace([], { id: 'b', project: 'C:\\y\\a' }), trace([], { id: 'c', project: '/z/b' })];
    expect(projectsOf(ts)).toEqual(['a', 'b']);
  });
});

describe('toolLabel', () => {
  it('shortens MCP tool names to server · tool', () => {
    expect(toolLabel('mcp__ccd_turn__wrap_up')).toBe('ccd_turn · wrap_up');
    expect(toolLabel('mcp__Claude_Browser__computer')).toBe('Claude_Browser · computer');
  });

  it('leaves other names alone', () => {
    expect(toolLabel('Bash')).toBe('Bash');
    expect(toolLabel('mcp__broken')).toBe('mcp__broken');
  });
});

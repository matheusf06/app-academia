const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('meubanco.db');

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      senha TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS planos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER,
      nome TEXT NOT NULL,
      finalidade TEXT,
      FOREIGN KEY(cliente_id) REFERENCES clientes(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS dias_plano (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plano_id INTEGER,
      dia_semana TEXT NOT NULL,
      FOREIGN KEY(plano_id) REFERENCES planos(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS exercicios_dia (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dia_id INTEGER,
      nome_exercicio TEXT NOT NULL,
      grupo_muscular TEXT,
      FOREIGN KEY(dia_id) REFERENCES dias_plano(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS series_exercicio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exercicio_id INTEGER,
      repeticoes INTEGER,
      FOREIGN KEY(exercicio_id) REFERENCES exercicios_dia(id)
    )
  `);

  db.run(`
  CREATE TABLE IF NOT EXISTS clientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    data_nascimento TEXT NOT NULL,
    genero TEXT,
    email TEXT,
    telefone TEXT,
    altura INTEGER,
    peso INTEGER,
    objetivo TEXT,
    nivel_experiencia TEXT,
    problemas_saude TEXT,
    medicacoes TEXT,
    lesoes TEXT,
    liberacao_medica TEXT
  )
`);
});

module.exports = db;

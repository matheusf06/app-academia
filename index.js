const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const port = 3000;

app.set('view engine', 'ejs');
app.set('views', __dirname + '/views');
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// Sessão
app.use(
  session({
    secret: 'segredo-seguro',
    resave: false,
    saveUninitialized: false,
  })
);

// Middleware de proteção
function protegerRota(req, res, next) {
  if (!req.session.usuarioId) {
    return res.redirect('/login');
  }
  next();
}

// Página principal
app.get('/', protegerRota, (req, res) => {
  db.get(
    'SELECT username FROM usuarios WHERE id = ?',
    [req.session.usuarioId],
    (err, usuario) => {
      res.render('index', { usuario });
    }
  );
});

// Login e cadastro teste
app.get('/login', (req, res) => {
  res.render('./usuarios', { erro: null });
});

app.get('/cadastro', (req, res) => {
  res.render('./usuarios/novo', { erro: null });
});

app.post('/login', (req, res) => {
  const { username, senha } = req.body;

  db.get(
    'SELECT * FROM usuarios WHERE username = ?',
    [username],
    async (err, usuario) => {
      if (!usuario) {
        return res.render('login', { erro: 'Usuário não encontrado.' });
      }

      const senhaCorreta = await bcrypt.compare(senha, usuario.senha);
      if (!senhaCorreta) {
        return res.render('login', { erro: 'Senha incorreta.' });
      }

      req.session.usuarioId = usuario.id;
      res.redirect('/');
    }
  );
});

app.post('/cadastro', async (req, res) => {
  const { username, senha } = req.body;
  const senhaHash = await bcrypt.hash(senha, 10);

  db.run(
    'INSERT INTO usuarios (username, senha) VALUES (?, ?)',
    [username, senhaHash],
    function (err) {
      if (err) {
        return res.render('cadastro', { erro: err });
      }

      req.session.usuarioId = this.lastID;
      res.redirect('/');
    }
  );
});

app.get('/exercicios/novo', protegerRota, (req, res) => {
  res.render('./exercicios/novo', { erro: null });
});
// Cadastrar novo plano de exercícios
app.post('/exercicios/novo', protegerRota, (req, res) => {
  const { nome, finalidade, dias } = req.body;
  const usuarioId = req.session.usuarioId;

  if (!nome || !finalidade || !dias || dias.length === 0) {
    return res.render('novo-exercicio', {
      erro: 'Preencha todos os campos obrigatórios.',
    });
  }

  db.run(
    `INSERT INTO planos (usuario_id, nome, finalidade) VALUES (?, ?, ?)`,
    [usuarioId, nome, finalidade],
    function (err) {
      if (err) {
        console.error(err);
        return res.render('novo-exercicio', {
          erro: 'Erro ao salvar plano.',
        });
      }

      const planoId = this.lastID;

      try {
        dias.forEach((dia) => {
          const diasDaSemana = Array.isArray(dia.diasDaSemana)
            ? dia.diasDaSemana
            : [dia.diasDaSemana];

          diasDaSemana.forEach((diaSemana) => {
            db.run(
              `INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)`,
              [planoId, diaSemana],
              function (err) {
                if (err) return console.error('Erro dia:', err);
                const diaId = this.lastID;

                if (dia.exercicios && Array.isArray(dia.exercicios)) {
                  dia.exercicios.forEach((ex) => {
                    db.run(
                      `INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)`,
                      [diaId, ex.nome, ex.grupo],
                      function (err) {
                        if (err) return console.error('Erro exercicio:', err);
                        const exercicioId = this.lastID;

                        if (ex.series && Array.isArray(ex.series)) {
                          ex.series.forEach((serie) => {
                            db.run(
                              `INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)`,
                              [exercicioId, serie.repeticoes],
                              (err) => {
                                if (err)
                                  return console.error('Erro série:', err);
                              }
                            );
                          });
                        }
                      }
                    );
                  });
                }
              }
            );
          });
        });
      } catch (erroInterno) {
        console.error(
          'Erro interno ao salvar dias/exercícios/séries:',
          erroInterno
        );
        return res.render('novo-exercicio', {
          erro: 'Erro interno ao salvar detalhes do plano.',
        });
      }
      res.redirect('/exercicios');
    }
  );
});

// Listar planos
app.get('/exercicios', protegerRota, (req, res) => {
  const usuarioId = req.session.usuarioId;

  db.all(
    'SELECT * FROM planos WHERE usuario_id = ?',
    [usuarioId],
    (err, planos) => {
      if (err) {
        return res.send('Erro ao carregar os planos.');
      }
      res.render('./exercicios', { exercicios: planos });
    }
  );
});

// Detalhar plano
app.get('/exercicios/:id', protegerRota, (req, res) => {
  const planoId = req.params.id;

  db.get(`SELECT * FROM planos WHERE id = ?`, [planoId], (err, plano) => {
    if (err || !plano) {
      return res.status(404).send('Plano não encontrado.');
    }

    db.all(
      `SELECT * FROM dias_plano WHERE plano_id = ?`,
      [planoId],
      (err, dias) => {
        if (err) {
          return res.status(500).send('Erro ao buscar os dias.');
        }

        const diasComExercicios = [];

        let diasProcessados = 0;

        if (dias.length === 0) {
          return res.render('./exercicios/exercicio', { plano, dias: [] });
        }

        dias.forEach((dia) => {
          db.all(
            `SELECT * FROM exercicios_dia WHERE dia_id = ?`,
            [dia.id],
            (err, exercicios) => {
              if (err) {
                return res.status(500).send('Erro ao buscar exercícios.');
              }

              let exerciciosComSeries = [];
              let exerciciosProcessados = 0;

              if (exercicios.length === 0) {
                diasComExercicios.push({ ...dia, exercicios: [] });
                diasProcessados++;
                if (diasProcessados === dias.length) {
                  res.render('./exercicios/exercicio', {
                    plano,
                    dias: diasComExercicios,
                  });
                }
              }

              exercicios.forEach((exercicio) => {
                db.all(
                  `SELECT * FROM series_exercicio WHERE exercicio_id = ?`,
                  [exercicio.id],
                  (err, series) => {
                    if (err) {
                      return res.status(500).send('Erro ao buscar séries.');
                    }

                    exerciciosComSeries.push({ ...exercicio, series });
                    exerciciosProcessados++;

                    if (exerciciosProcessados === exercicios.length) {
                      diasComExercicios.push({
                        ...dia,
                        exercicios: exerciciosComSeries,
                      });

                      diasProcessados++;

                      if (diasProcessados === dias.length) {
                        res.render('./exercicios/exercicio', {
                          plano,
                          dias: diasComExercicios,
                        });
                      }
                    }
                  }
                );
              });
            }
          );
        });
      }
    );
  });
});

// Editar plano (GET)
app.get('/exercicios/:id/editar', protegerRota, (req, res) => {
  const planoId = req.params.id;

  db.get('SELECT * FROM planos WHERE id = ?', [planoId], (err, plano) => {
    if (err || !plano) return res.status(404).send('Plano não encontrado.');

    db.all(
      'SELECT * FROM dias_plano WHERE plano_id = ?',
      [planoId],
      (err, dias) => {
        if (err) return res.status(500).send('Erro ao buscar dias.');

        let diasComExercicios = [];
        let diasProcessados = 0;

        if (dias.length === 0) {
          // Renderiza formulário de edição vazio (ou só plano)
          return res.render('./exercicios/editar', { plano, dias: [] });
        }

        dias.forEach((dia) => {
          db.all(
            'SELECT * FROM exercicios_dia WHERE dia_id = ?',
            [dia.id],
            (err, exercicios) => {
              if (err)
                return res.status(500).send('Erro ao buscar exercícios.');

              let exerciciosComSeries = [];
              let exerciciosProcessados = 0;

              if (exercicios.length === 0) {
                diasComExercicios.push({ ...dia, exercicios: [] });
                diasProcessados++;
                if (diasProcessados === dias.length) {
                  return res.render('./exercicios/editar', {
                    plano,
                    dias: diasComExercicios,
                  });
                }
              }

              exercicios.forEach((exercicio) => {
                db.all(
                  'SELECT * FROM series_exercicio WHERE exercicio_id = ?',
                  [exercicio.id],
                  (err, series) => {
                    if (err)
                      return res.status(500).send('Erro ao buscar séries.');

                    exerciciosComSeries.push({ ...exercicio, series });
                    exerciciosProcessados++;

                    if (exerciciosProcessados === exercicios.length) {
                      diasComExercicios.push({
                        ...dia,
                        exercicios: exerciciosComSeries,
                      });
                      diasProcessados++;

                      if (diasProcessados === dias.length) {
                        res.render('./exercicios/editar', {
                          plano,
                          dias: diasComExercicios,
                        });
                      }
                    }
                  }
                );
              });
            }
          );
        });
      }
    );
  });
});

// Editar plano (POST) - Implementação completa
app.post('/exercicios/:id/editar', protegerRota, async (req, res) => {
  const planoId = req.params.id;
  const { nome, finalidade, dias } = req.body;
  const usuarioId = req.session.usuarioId;

  console.log('Dados recebidos:', JSON.stringify(req.body, null, 2));

  // Função auxiliar para buscar dados do plano para re-renderizar em caso de erro
  const buscarDadosPlano = (callback) => {
    db.get(
      'SELECT * FROM planos WHERE id = ? AND usuario_id = ?',
      [planoId, usuarioId],
      (err, plano) => {
        if (err || !plano) {
          return res.status(404).send('Plano não encontrado.');
        }

        db.all(
          'SELECT * FROM dias_plano WHERE plano_id = ?',
          [planoId],
          (err, diasDb) => {
            if (err) {
              return res.status(500).send('Erro ao buscar dados.');
            }

            let diasComExercicios = [];
            let diasProcessados = 0;

            if (diasDb.length === 0) {
              return callback(plano, []);
            }

            diasDb.forEach((dia) => {
              db.all(
                'SELECT * FROM exercicios_dia WHERE dia_id = ?',
                [dia.id],
                (err, exercicios) => {
                  if (err)
                    return res.status(500).send('Erro ao buscar exercícios.');

                  let exerciciosComSeries = [];
                  let exerciciosProcessados = 0;

                  if (exercicios.length === 0) {
                    diasComExercicios.push({ ...dia, exercicios: [] });
                    diasProcessados++;
                    if (diasProcessados === diasDb.length) {
                      callback(plano, diasComExercicios);
                    }
                    return;
                  }

                  exercicios.forEach((exercicio) => {
                    db.all(
                      'SELECT * FROM series_exercicio WHERE exercicio_id = ?',
                      [exercicio.id],
                      (err, series) => {
                        if (err)
                          return res.status(500).send('Erro ao buscar séries.');

                        exerciciosComSeries.push({ ...exercicio, series });
                        exerciciosProcessados++;

                        if (exerciciosProcessados === exercicios.length) {
                          diasComExercicios.push({
                            ...dia,
                            exercicios: exerciciosComSeries,
                          });
                          diasProcessados++;

                          if (diasProcessados === diasDb.length) {
                            callback(plano, diasComExercicios);
                          }
                        }
                      }
                    );
                  });
                }
              );
            });
          }
        );
      }
    );
  };

  // Validação básica
  if (!nome || !finalidade) {
    return buscarDadosPlano((plano, diasData) => {
      res.render('editar-exercicio', {
        plano,
        dias: diasData,
        erro: 'Preencha todos os campos obrigatórios.',
      });
    });
  }

  if (!dias || !Array.isArray(dias) || dias.length === 0) {
    return buscarDadosPlano((plano, diasData) => {
      res.render('editar-exercicio', {
        plano,
        dias: diasData,
        erro: 'Adicione pelo menos um dia de treino.',
      });
    });
  }

  // Validar estrutura dos dias
  for (let i = 0; i < dias.length; i++) {
    const dia = dias[i];
    if (
      !dia.diasDaSemana ||
      !Array.isArray(dia.diasDaSemana) ||
      dia.diasDaSemana.length === 0
    ) {
      return buscarDadosPlano((plano, diasData) => {
        res.render('editar-exercicio', {
          plano,
          dias: diasData,
          erro: `Selecione pelo menos um dia da semana para o Dia ${i + 1}.`,
        });
      });
    }

    if (dia.exercicios && Array.isArray(dia.exercicios)) {
      for (let j = 0; j < dia.exercicios.length; j++) {
        const exercicio = dia.exercicios[j];
        if (!exercicio.nome || !exercicio.grupo) {
          return buscarDadosPlano((plano, diasData) => {
            res.render('editar-exercicio', {
              plano,
              dias: diasData,
              erro: `Preencha nome e grupo do exercício ${j + 1} no Dia ${
                i + 1
              }.`,
            });
          });
        }

        if (
          !exercicio.series ||
          !Array.isArray(exercicio.series) ||
          exercicio.series.length === 0
        ) {
          return buscarDadosPlano((plano, diasData) => {
            res.render('editar-exercicio', {
              plano,
              dias: diasData,
              erro: `Adicione pelo menos uma série para o exercício "${exercicio.nome}".`,
            });
          });
        }
      }
    }
  }

  // Iniciar transação para garantir consistência
  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    // 1. Atualizar dados básicos do plano
    db.run(
      'UPDATE planos SET nome = ?, finalidade = ? WHERE id = ? AND usuario_id = ?',
      [nome, finalidade, planoId, usuarioId],
      function (err) {
        if (err) {
          console.error('Erro ao atualizar plano:', err);
          db.run('ROLLBACK');
          return buscarDadosPlano((plano, diasData) => {
            res.render('editar-exercicio', {
              plano,
              dias: diasData,
              erro: 'Erro ao atualizar o plano.',
            });
          });
        }

        if (this.changes === 0) {
          db.run('ROLLBACK');
          return res
            .status(404)
            .send('Plano não encontrado ou não autorizado.');
        }

        // 2. Remover todos os dados antigos do plano
        db.run(
          'DELETE FROM series_exercicio WHERE exercicio_id IN (SELECT id FROM exercicios_dia WHERE dia_id IN (SELECT id FROM dias_plano WHERE plano_id = ?))',
          [planoId],
          (err) => {
            if (err) {
              console.error('Erro ao deletar séries:', err);
              db.run('ROLLBACK');
              return buscarDadosPlano((plano, diasData) => {
                res.render('editar-exercicio', {
                  plano,
                  dias: diasData,
                  erro: 'Erro ao atualizar dados.',
                });
              });
            }

            db.run(
              'DELETE FROM exercicios_dia WHERE dia_id IN (SELECT id FROM dias_plano WHERE plano_id = ?)',
              [planoId],
              (err) => {
                if (err) {
                  console.error('Erro ao deletar exercícios:', err);
                  db.run('ROLLBACK');
                  return buscarDadosPlano((plano, diasData) => {
                    res.render('editar-exercicio', {
                      plano,
                      dias: diasData,
                      erro: 'Erro ao atualizar dados.',
                    });
                  });
                }

                db.run(
                  'DELETE FROM dias_plano WHERE plano_id = ?',
                  [planoId],
                  (err) => {
                    if (err) {
                      console.error('Erro ao deletar dias:', err);
                      db.run('ROLLBACK');
                      return buscarDadosPlano((plano, diasData) => {
                        res.render('editar-exercicio', {
                          plano,
                          dias: diasData,
                          erro: 'Erro ao atualizar dados.',
                        });
                      });
                    }

                    // 3. Inserir novos dados
                    let diasProcessados = 0;
                    let erroOcorreu = false;

                    if (dias.length === 0) {
                      db.run('COMMIT');
                      return res.redirect('/exercicios/' + planoId);
                    }

                    dias.forEach((dia, diaIndex) => {
                      if (erroOcorreu) return;

                      const diasDaSemana = Array.isArray(dia.diasDaSemana)
                        ? dia.diasDaSemana
                        : [dia.diasDaSemana];

                      let diasSemanaProcessados = 0;

                      diasDaSemana.forEach((diaSemana) => {
                        if (erroOcorreu) return;

                        db.run(
                          'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
                          [planoId, diaSemana],
                          function (err) {
                            if (err) {
                              console.error('Erro ao inserir dia:', err);
                              erroOcorreu = true;
                              db.run('ROLLBACK');
                              return buscarDadosPlano((plano, diasData) => {
                                res.render('editar-exercicio', {
                                  plano,
                                  dias: diasData,
                                  erro: 'Erro ao salvar dias.',
                                });
                              });
                            }

                            const diaId = this.lastID;

                            if (
                              dia.exercicios &&
                              Array.isArray(dia.exercicios) &&
                              dia.exercicios.length > 0
                            ) {
                              let exerciciosProcessados = 0;

                              dia.exercicios.forEach((exercicio) => {
                                if (erroOcorreu) return;

                                db.run(
                                  'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                                  [diaId, exercicio.nome, exercicio.grupo],
                                  function (err) {
                                    if (err) {
                                      console.error(
                                        'Erro ao inserir exercício:',
                                        err
                                      );
                                      erroOcorreu = true;
                                      db.run('ROLLBACK');
                                      return buscarDadosPlano(
                                        (plano, diasData) => {
                                          res.render('editar-exercicio', {
                                            plano,
                                            dias: diasData,
                                            erro: 'Erro ao salvar exercícios.',
                                          });
                                        }
                                      );
                                    }

                                    const exercicioId = this.lastID;

                                    if (
                                      exercicio.series &&
                                      Array.isArray(exercicio.series) &&
                                      exercicio.series.length > 0
                                    ) {
                                      let seriesProcessadas = 0;

                                      exercicio.series.forEach((serie) => {
                                        if (erroOcorreu) return;

                                        db.run(
                                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                                          [exercicioId, serie.repeticoes],
                                          (err) => {
                                            if (err) {
                                              console.error(
                                                'Erro ao inserir série:',
                                                err
                                              );
                                              erroOcorreu = true;
                                              db.run('ROLLBACK');
                                              return buscarDadosPlano(
                                                (plano, diasData) => {
                                                  res.render(
                                                    'editar-exercicio',
                                                    {
                                                      plano,
                                                      dias: diasData,
                                                      erro: 'Erro ao salvar séries.',
                                                    }
                                                  );
                                                }
                                              );
                                            }

                                            seriesProcessadas++;
                                            if (
                                              seriesProcessadas ===
                                              exercicio.series.length
                                            ) {
                                              exerciciosProcessados++;
                                              if (
                                                exerciciosProcessados ===
                                                dia.exercicios.length
                                              ) {
                                                diasSemanaProcessados++;
                                                if (
                                                  diasSemanaProcessados ===
                                                  diasDaSemana.length
                                                ) {
                                                  diasProcessados++;
                                                  if (
                                                    diasProcessados ===
                                                      dias.length &&
                                                    !erroOcorreu
                                                  ) {
                                                    db.run('COMMIT', (err) => {
                                                      if (err) {
                                                        console.error(
                                                          'Erro ao fazer commit:',
                                                          err
                                                        );
                                                        return buscarDadosPlano(
                                                          (plano, diasData) => {
                                                            res.render(
                                                              'editar-exercicio',
                                                              {
                                                                plano,
                                                                dias: diasData,
                                                                erro: 'Erro ao finalizar atualização.',
                                                              }
                                                            );
                                                          }
                                                        );
                                                      }
                                                      res.redirect(
                                                        '/exercicios/' + planoId
                                                      );
                                                    });
                                                  }
                                                }
                                              }
                                            }
                                          }
                                        );
                                      });
                                    } else {
                                      exerciciosProcessados++;
                                      if (
                                        exerciciosProcessados ===
                                        dia.exercicios.length
                                      ) {
                                        diasSemanaProcessados++;
                                        if (
                                          diasSemanaProcessados ===
                                          diasDaSemana.length
                                        ) {
                                          diasProcessados++;
                                          if (
                                            diasProcessados === dias.length &&
                                            !erroOcorreu
                                          ) {
                                            db.run('COMMIT', (err) => {
                                              if (err) {
                                                console.error(
                                                  'Erro ao fazer commit:',
                                                  err
                                                );
                                                return buscarDadosPlano(
                                                  (plano, diasData) => {
                                                    res.render(
                                                      'editar-exercicio',
                                                      {
                                                        plano,
                                                        dias: diasData,
                                                        erro: 'Erro ao finalizar atualização.',
                                                      }
                                                    );
                                                  }
                                                );
                                              }
                                              res.redirect(
                                                '/exercicios/' + planoId
                                              );
                                            });
                                          }
                                        }
                                      }
                                    }
                                  }
                                );
                              });
                            } else {
                              diasSemanaProcessados++;
                              if (
                                diasSemanaProcessados === diasDaSemana.length
                              ) {
                                diasProcessados++;
                                if (
                                  diasProcessados === dias.length &&
                                  !erroOcorreu
                                ) {
                                  db.run('COMMIT', (err) => {
                                    if (err) {
                                      console.error(
                                        'Erro ao fazer commit:',
                                        err
                                      );
                                      return buscarDadosPlano(
                                        (plano, diasData) => {
                                          res.render('editar-exercicio', {
                                            plano,
                                            dias: diasData,
                                            erro: 'Erro ao finalizar atualização.',
                                          });
                                        }
                                      );
                                    }
                                    res.redirect('/exercicios/' + planoId);
                                  });
                                }
                              }
                            }
                          }
                        );
                      });
                    });
                  }
                );
              }
            );
          }
        );
      }
    );
  });
});

// Logout
app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('./usuarios');
});

// Cliente (GET)
app.get('/clientes', (req, res) => {
  res.render('./clientes', { erro: null });
});

// Novos usuarios (GET)
app.get('/novo-cliente', (req, res) => {
  res.render('./clientes/novo', { erro: null });
});

// Criar usuário 'adm' se não existir
db.get(
  'SELECT * FROM usuarios WHERE username = ?',
  ['adm'],
  async (err, row) => {
    if (err) {
      console.error('Erro ao verificar usuário admin:', err);
      return;
    }

    if (!row) {
      const senhaHash = await bcrypt.hash('adm', 10);
      db.run(
        'INSERT INTO usuarios (username, senha) VALUES (?, ?)',
        ['adm', senhaHash],
        (err) => {
          if (err) {
            console.error('Erro ao criar usuário admin:', err);
          } else {
            console.log('Usuário admin criado com sucesso.');
          }
        }
      );
    } else {
      console.log('Usuário admin já existe.');
    }
  }
);

// Script para criar planos de exercício automaticamente
db.get('SELECT COUNT(*) as total FROM planos', [], (err, row) => {
  if (err) {
    console.error('Erro ao verificar planos existentes:', err);
    return;
  }

  if (row.total === 0) {
    // Primeiro, pegar o ID do usuário adm
    db.get(
      'SELECT id FROM usuarios WHERE username = ?',
      ['adm'],
      (err, adm) => {
        if (err || !adm) {
          return console.error('Erro ao obter ID do admin:', err);
        }

        const usuarioId = adm.id;

        // ========== PLANO 1: PERDA DE PESO ==========
        db.run(
          'INSERT INTO planos (usuario_id, nome, finalidade) VALUES (?, ?, ?)',
          [usuarioId, 'Plano Perda de Peso', 'Perda de peso'],
          function (err) {
            if (err) {
              return console.error(
                'Erro ao inserir plano de perda de peso:',
                err
              );
            }

            const planoPerdasId = this.lastID;

            // DIA 1 - Segunda/Quarta (Cardio + Funcional)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoPerdasId, 'segunda,quarta'],
              function (err) {
                if (err) {
                  return console.error('Erro ao inserir dia 1:', err);
                }

                const dia1Id = this.lastID;
                const exerciciosDia1 = [
                  { nome: 'Agachamento livre', grupo: 'pernas' },
                  { nome: 'Flexão de braço', grupo: 'peito' },
                  { nome: 'Prancha', grupo: 'abdomen' },
                  { nome: 'Puxada frontal', grupo: 'costas' },
                ];

                exerciciosDia1.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia1Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // 4 séries de 15 repetições (alto volume para queima)
                      for (let i = 0; i < 4; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, 15],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            // DIA 2 - Terça/Quinta (Full Body)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoPerdasId, 'terca,quinta'],
              function (err) {
                if (err) {
                  return console.error('Erro ao inserir dia 2:', err);
                }

                const dia2Id = this.lastID;
                const exerciciosDia2 = [
                  { nome: 'Leg press', grupo: 'pernas' },
                  { nome: 'Remada curvada', grupo: 'costas' },
                  { nome: 'Elevação lateral', grupo: 'ombros' },
                  { nome: 'Abdominal bicicleta', grupo: 'abdomen' },
                ];

                exerciciosDia2.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia2Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // 3 séries de 12-15 repetições
                      const reps = ex.nome === 'Abdominal bicicleta' ? 20 : 12;
                      for (let i = 0; i < 3; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, reps],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            // DIA 3 - Sexta (Cardio + Core)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoPerdasId, 'sexta'],
              function (err) {
                if (err) {
                  return console.error('Erro ao inserir dia 3:', err);
                }

                const dia3Id = this.lastID;
                const exerciciosDia3 = [
                  { nome: 'Rosca alternada', grupo: 'biceps' },
                  { nome: 'Tríceps corda', grupo: 'triceps' },
                  { nome: 'Cadeira extensora', grupo: 'pernas' },
                  { nome: 'Abdominal reto', grupo: 'abdomen' },
                ];

                exerciciosDia3.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia3Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // 3 séries de 15 repetições
                      for (let i = 0; i < 3; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, 15],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            console.log('Plano de Perda de Peso criado com sucesso!');
          }
        );

        // ========== PLANO 2: HIPERTROFIA ==========
        db.run(
          'INSERT INTO planos (usuario_id, nome, finalidade) VALUES (?, ?, ?)',
          [usuarioId, 'Plano Hipertrofia', 'Hipertrofia'],
          function (err) {
            if (err) {
              return console.error(
                'Erro ao inserir plano de hipertrofia:',
                err
              );
            }

            const planoHipertrofiaId = this.lastID;

            // DIA 1 - Segunda (Peito + Tríceps)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoHipertrofiaId, 'segunda'],
              function (err) {
                if (err) {
                  return console.error(
                    'Erro ao inserir dia 1 hipertrofia:',
                    err
                  );
                }

                const dia1Id = this.lastID;
                const exerciciosDia1 = [
                  { nome: 'Supino reto', grupo: 'peito' },
                  { nome: 'Supino inclinado', grupo: 'peito' },
                  { nome: 'Crucifixo', grupo: 'peito' },
                  { nome: 'Tríceps testa', grupo: 'triceps' },
                  { nome: 'Tríceps corda', grupo: 'triceps' },
                ];

                exerciciosDia1.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia1Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // 4 séries de 8-10 repetições (hipertrofia)
                      const reps = ex.grupo === 'peito' ? 8 : 10;
                      for (let i = 0; i < 4; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, reps],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            // DIA 2 - Terça (Costas + Bíceps)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoHipertrofiaId, 'terca'],
              function (err) {
                if (err) {
                  return console.error(
                    'Erro ao inserir dia 2 hipertrofia:',
                    err
                  );
                }

                const dia2Id = this.lastID;
                const exerciciosDia2 = [
                  { nome: 'Puxada frontal', grupo: 'costas' },
                  { nome: 'Remada curvada', grupo: 'costas' },
                  { nome: 'Pulldown', grupo: 'costas' },
                  { nome: 'Rosca direta', grupo: 'biceps' },
                  { nome: 'Rosca martelo', grupo: 'biceps' },
                ];

                exerciciosDia2.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia2Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // 4 séries de 8-10 repetições
                      for (let i = 0; i < 4; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, 8],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            // DIA 3 - Quinta (Pernas)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoHipertrofiaId, 'quinta'],
              function (err) {
                if (err) {
                  return console.error(
                    'Erro ao inserir dia 3 hipertrofia:',
                    err
                  );
                }

                const dia3Id = this.lastID;
                const exerciciosDia3 = [
                  { nome: 'Agachamento livre', grupo: 'pernas' },
                  { nome: 'Leg press', grupo: 'pernas' },
                  { nome: 'Cadeira extensora', grupo: 'pernas' },
                  { nome: 'Cadeira abdutora', grupo: 'pernas' },
                ];

                exerciciosDia3.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia3Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // 4 séries de 10-12 repetições para pernas
                      const reps = ex.nome === 'Agachamento livre' ? 10 : 12;
                      for (let i = 0; i < 4; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, reps],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            // DIA 4 - Sexta (Ombros + Abdômen)
            db.run(
              'INSERT INTO dias_plano (plano_id, dia_semana) VALUES (?, ?)',
              [planoHipertrofiaId, 'sexta'],
              function (err) {
                if (err) {
                  return console.error(
                    'Erro ao inserir dia 4 hipertrofia:',
                    err
                  );
                }

                const dia4Id = this.lastID;
                const exerciciosDia4 = [
                  { nome: 'Desenvolvimento', grupo: 'ombros' },
                  { nome: 'Elevação lateral', grupo: 'ombros' },
                  { nome: 'Remada alta', grupo: 'ombros' },
                  { nome: 'Abdominal reto', grupo: 'abdomen' },
                  { nome: 'Prancha', grupo: 'abdomen' },
                ];

                exerciciosDia4.forEach((ex) => {
                  db.run(
                    'INSERT INTO exercicios_dia (dia_id, nome_exercicio, grupo_muscular) VALUES (?, ?, ?)',
                    [dia4Id, ex.nome, ex.grupo],
                    function (err) {
                      if (err) {
                        return console.error('Erro ao inserir exercício:', err);
                      }

                      const exercicioId = this.lastID;
                      // Séries diferenciadas por grupo
                      const series = ex.grupo === 'ombros' ? 4 : 3;
                      const reps = ex.grupo === 'ombros' ? 10 : 15;

                      for (let i = 0; i < series; i++) {
                        db.run(
                          'INSERT INTO series_exercicio (exercicio_id, repeticoes) VALUES (?, ?)',
                          [exercicioId, reps],
                          (err) => {
                            if (err)
                              console.error('Erro ao inserir série:', err);
                          }
                        );
                      }
                    }
                  );
                });
              }
            );

            console.log('Plano de Hipertrofia criado com sucesso!');
          }
        );

        console.log('Ambos os planos foram criados com sucesso!');
      }
    );
  } else {
    console.log('Planos já existem no banco de dados.');
  }
});

// Iniciar servidor
app.listen(port, () => {
  console.log(`Servidor rodando em http://localhost:${port}`);
});

const Yup = require("yup");
const { Op } = require("sequelize");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const User = require("../models/user");
const JWT_SECRET = require("../config/jwt");
const { enviarEmailRecuperacao } = require("../config/mailer");

// ==========================================
// CONFIGURAÇÕES
// ==========================================

const publicFields = [
  "id",
  "name",
  "email",
  "provider",
  "setup_completed",
  "created_at",
  "updated_at",
];

// ==========================================
// FUNÇÕES AUXILIARES
// ==========================================

// Formata os dados públicos do usuário
const formatUserResponse = (user) => {
  const data = user.toJSON ? user.toJSON() : user;

  return {
    id: String(data.id).padStart(3, "0"),
    name: data.name,
    email: data.email,
    provider: data.provider,
    setup_completed: data.setup_completed,
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
};

// Retorna erro de validação
const validationError = (res, error) => {
  return res.status(400).json({
    error: "Falha na validação.",
    messages: error.errors,
  });
};

// ==========================================
// CONTROLLER DE USUÁRIOS
// ==========================================

class UserController {
  // ----------------------------------------
  // LISTAR USUÁRIOS
  // ----------------------------------------

  async index(req, res) {
    try {
      const users = await User.findAll({
        attributes: publicFields,
      });

      return res.json(users.map(formatUserResponse));
    } catch (error) {
      return res.status(500).json({
        error: "Erro ao buscar usuários.",
      });
    }
  }

  // ----------------------------------------
  // BUSCAR USUÁRIO POR ID
  // ----------------------------------------

  async show(req, res) {
    try {
      const user = await User.findByPk(req.params.id, {
        attributes: publicFields,
      });

      if (!user) {
        return res.status(404).json({
          error: "Usuário não encontrado.",
        });
      }

      return res.json(formatUserResponse(user));
    } catch (error) {
      return res.status(500).json({
        error: "Erro ao buscar usuário.",
      });
    }
  }

  // ----------------------------------------
  // CADASTRAR USUÁRIO
  // ----------------------------------------

  async store(req, res) {
    const schema = Yup.object().shape({
      name: Yup.string().trim().required("O nome é obrigatório."),

      email: Yup.string()
        .trim()
        .email("E-mail inválido.")
        .required("O e-mail é obrigatório."),

      password: Yup.string()
        .required("A senha é obrigatória.")
        .min(6, "A senha deve ter pelo menos 6 caracteres.")
        .matches(/[A-Z]/, "A senha precisa de uma letra maiúscula.")
        .matches(/[a-z]/, "A senha precisa de uma letra minúscula.")
        .matches(/[0-9]/, "A senha precisa de um número."),

      provider: Yup.boolean().default(false),
    });

    let data;

    try {
      data = await schema.validate(req.body, {
        abortEarly: false,
        stripUnknown: true,
      });
    } catch (error) {
      return validationError(res, error);
    }

    try {
      // Verifica duplicidade de nome e e-mail
      const existingUser = await User.findOne({
        where: {
          [Op.or]: [{ name: data.name }, { email: data.email }],
        },
      });

      if (existingUser) {
        if (existingUser.email === data.email) {
          return res.status(400).json({
            error: "E-mail já cadastrado.",
          });
        }

        if (existingUser.name === data.name) {
          return res.status(400).json({
            error: "Nome já cadastrado.",
          });
        }
      }

      const user = await User.create(data);

      return res.status(201).json(formatUserResponse(user));
    } catch (error) {
      console.error("Erro no cadastro:", error);

      return res.status(500).json({
        error: "Erro ao cadastrar usuário.",
      });
    }
  }

  // ----------------------------------------
  // LOGIN
  // ----------------------------------------

  async login(req, res) {
    // Aceita login, email ou name
    const body = req.body || {};

    const loginValue = body.login || body.email || body.name;

    const schema = Yup.object().shape({
      login: Yup.string().trim().required("Informe seu nome ou e-mail."),

      password: Yup.string().required("A senha é obrigatória."),
    });

    let data;

    try {
      data = await schema.validate(
        {
          login: loginValue,
          password: body.password,
        },
        {
          abortEarly: false,
        },
      );
    } catch (error) {
      return validationError(res, error);
    }

    try {
      // Procura pelo nome ou e-mail
      const user = await User.findOne({
        where: {
          [Op.or]: [{ email: data.login }, { name: data.login }],
        },
      });

      // Verifica usuário e senha
      if (!user || !(await user.checkPassword(data.password))) {
        return res.status(401).json({
          error: "Nome, e-mail ou senha inválidos.",
        });
      }

      // Gera token JWT
      const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "1d" });

      return res.json({
        user: formatUserResponse(user),
        token,
      });
    } catch (error) {
      console.error("Erro no login:", error);

      return res.status(500).json({
        error: "Erro ao realizar login.",
      });
    }
  }

  // ----------------------------------------
  // ATUALIZAR USUÁRIO
  // ----------------------------------------

  async update(req, res) {
    const schema = Yup.object().shape({
      name: Yup.string().trim().notRequired(),

      email: Yup.string().trim().email("E-mail inválido.").notRequired(),

      oldPassword: Yup.string().notRequired(),

      password: Yup.string()
        .notRequired()
        .min(6, "A senha deve ter no mínimo 6 caracteres.")
        .matches(/[A-Z]/, "A senha precisa de uma letra maiúscula.")
        .matches(/[a-z]/, "A senha precisa de uma letra minúscula.")
        .matches(/[0-9]/, "A senha precisa de um número."),

      confirmPassword: Yup.string().notRequired(),
    });

    let data;

    try {
      data = await schema.validate(req.body, {
        abortEarly: false,
        stripUnknown: true,
      });
    } catch (error) {
      return validationError(res, error);
    }

    try {
      const user = await User.findByPk(req.params.id);

      if (!user) {
        return res.status(404).json({
          error: "Usuário não encontrado.",
        });
      }

      // Verifica se a senha atual foi informada
      if (data.password && !data.oldPassword) {
        return res.status(400).json({
          error: "Informe sua senha atual.",
        });
      }

      // Confere a senha atual
      if (data.oldPassword) {
        const passwordIsValid = await user.checkPassword(data.oldPassword);

        if (!passwordIsValid) {
          return res.status(401).json({
            error: "Senha atual incorreta.",
          });
        }
      }

      // Confirma a nova senha
      if (data.password !== data.confirmPassword && data.password) {
        return res.status(400).json({
          error: "As senhas não conferem.",
        });
      }

      // Verifica duplicidade de nome e e-mail
      const conditions = [];

      if (data.name && data.name !== user.name) {
        conditions.push({ name: data.name });
      }

      if (data.email && data.email !== user.email) {
        conditions.push({ email: data.email });
      }

      if (conditions.length > 0) {
        const existingUser = await User.findOne({
          where: {
            [Op.or]: conditions,
            id: {
              [Op.ne]: user.id,
            },
          },
        });

        if (existingUser) {
          return res.status(400).json({
            error: "Nome ou e-mail já cadastrado.",
          });
        }
      }

      // Atualiza somente os campos permitidos
      const updateData = {};

      if (data.name) updateData.name = data.name;
      if (data.email) updateData.email = data.email;
      if (data.password) updateData.password = data.password;

      await user.update(updateData);

      return res.json(formatUserResponse(user));
    } catch (error) {
      console.error("Erro ao atualizar usuário:", error);

      return res.status(500).json({
        error: "Erro ao atualizar usuário.",
      });
    }
  }

  // ----------------------------------------
  // EXCLUIR USUÁRIO
  // ----------------------------------------

  async delete(req, res) {
    try {
      const user = await User.findByPk(req.params.id);

      if (!user) {
        return res.status(404).json({
          error: "Usuário não encontrado.",
        });
      }

      await user.destroy();

      return res.status(204).send();
    } catch (error) {
      return res.status(500).json({
        error: "Erro ao excluir usuário.",
      });
    }
  }

  // ----------------------------------------
  // ESQUECI MINHA SENHA
  // ----------------------------------------

  async esqueciSenha(req, res) {
    try {
      const { email } = req.body;

      if (!email) {
        return res.status(400).json({
          error: "Informe seu e-mail.",
        });
      }

      const user = await User.findOne({
        where: { email },
      });

      if (!user) {
        return res.status(404).json({
          error: "Usuário não encontrado.",
        });
      }

      // Gera token de recuperação
      const token = crypto.randomBytes(20).toString("hex");

      const expiration = new Date();
      expiration.setHours(expiration.getHours() + 1);

      // Salva token e expiração
      user.reset_password_token = token;
      user.reset_password_expires = expiration;

      await user.save();

      // Envia e-mail
      await enviarEmailRecuperacao(user.email, token);

      return res.json({
        message: "E-mail de recuperação enviado com sucesso!",
      });
    } catch (error) {
      console.error("Erro na recuperação:", error);

      return res.status(500).json({
        error: "Erro ao processar recuperação de senha.",
      });
    }
  }

  // ----------------------------------------
  // CONCLUIR SETUP INICIAL
  // ----------------------------------------

  async concluirSetup(req, res) {
    try {
      const user = await User.findByPk(req.userId);

      if (!user) {
        return res.status(404).json({
          error: "Usuário não encontrado.",
        });
      }

      user.setup_completed = true;

      await user.save();

      return res.json({
        message: "Setup concluído!",
        setup_completed: true,
      });
    } catch (error) {
      console.error("Erro no setup:", error);

      return res.status(500).json({
        error: "Erro ao concluir setup.",
      });
    }
  }
}

module.exports = new UserController();

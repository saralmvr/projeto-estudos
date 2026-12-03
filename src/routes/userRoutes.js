const { Router } = require("express");
const UserController = require("../controllers/userscontroller");
const authMiddleware = require("../middlewares/authMiddleware");
const resetPasswordController = require("../controllers/userscontroller");

const routes = new Router();

routes.post("/users", UserController.store);
routes.post("/login", UserController.login);

routes.use(authMiddleware);
routes.patch("/users/setup/concluir", UserController.concluirSetup);
routes.get("/users", UserController.index);
routes.get("/users/:id", UserController.show);
routes.put("/users/:id", UserController.update);
routes.delete("/users/:id", UserController.delete);

module.exports = routes;

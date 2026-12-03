module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("users", "setup_completed", {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("users", "setup_completed");
  },
};

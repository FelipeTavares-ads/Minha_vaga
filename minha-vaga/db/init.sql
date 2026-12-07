-- Um único servidor PostgreSQL, mas um BANCO separado para cada microsserviço.
-- Cada serviço só conhece a string de conexão do seu próprio banco (requisito R3).
CREATE DATABASE rotas_db;
CREATE DATABASE reservas_db;
CREATE DATABASE avisos_db;

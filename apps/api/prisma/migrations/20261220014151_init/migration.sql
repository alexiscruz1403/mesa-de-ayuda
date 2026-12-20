-- Extensions: citext for case-insensitive emails (users, customers), pgcrypto for crypto helpers.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- CreateEnum
CREATE TYPE "staff_role" AS ENUM ('admin', 'supervisor', 'agent');

-- CreateEnum
CREATE TYPE "presence_status" AS ENUM ('online', 'away', 'offline');

-- CreateEnum
CREATE TYPE "ticket_status" AS ENUM ('new', 'open', 'pending', 'on_hold', 'resolved', 'closed');

-- CreateEnum
CREATE TYPE "ticket_priority" AS ENUM ('low', 'medium', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "ticket_channel" AS ENUM ('portal', 'email', 'phone', 'chat', 'internal');

-- CreateEnum
CREATE TYPE "author_type" AS ENUM ('user', 'customer', 'system');

-- CreateEnum
CREATE TYPE "assign_strategy" AS ENUM ('round_robin', 'least_loaded', 'manual');

-- CreateEnum
CREATE TYPE "sla_state" AS ENUM ('ok', 'warning', 'breached', 'met');

-- CreateTable
CREATE TABLE "settings" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

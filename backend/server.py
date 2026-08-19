from contextlib import asynccontextmanager
from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

from agent.core.character.character_service import ensure_seed
from agent.core.events.event_queue import event_queue
from agent.database.db import init_db
from agent.routers.api import router as agent_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    await ensure_seed()
    event_queue.start()
    yield
    await event_queue.stop()


app = FastAPI(lifespan=lifespan, title="Autonomous AI Virtual Streamer — MVP1")

api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "AI Streamer Agent MVP1", "status": "ok"}


api_router.include_router(agent_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Include the router in the main app — must stay last.
app.include_router(api_router)

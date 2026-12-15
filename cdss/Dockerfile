FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
# Model weights are stored in the image, so the service needs no internet at run time.
ENV TORCH_HOME=/models/torch
ENV XDG_CACHE_HOME=/models/cache
# torchxrayvision keeps its weights under ~/.torchxrayvision: one fixed home for build and run time.
ENV HOME=/models

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# PyTorch (CPU build) and the AI model packages, in their own layers so they are cached.
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.6.0 torchvision==0.21.0
COPY requirements-ai.txt .
RUN pip install --no-cache-dir --retries 10 --timeout 120 -r requirements-ai.txt

COPY xray_ai.py lung_ai.py ./
# Download both pretrained models once, at build time.
RUN mkdir -p /models && python -c "import xray_ai, lung_ai; xray_ai.warm_up(); lung_ai.warm_up(); print('models ready')"

COPY app.py ct_analysis.py ./
RUN useradd --system --home /app cdss && chown -R cdss /models
USER cdss
EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
